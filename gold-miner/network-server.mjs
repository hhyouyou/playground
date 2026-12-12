import http from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { stat, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import WebSocket, { WebSocketServer } from 'ws';
import {
  ERROR_CODES,
  MESSAGE_TYPES,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  WS_PATH,
  createError,
  createMessage,
  createSnapshot,
  isValidRoomCode,
  parseMessage,
  validateMessage,
} from './network-protocol.js';

const DEFAULT_GRACE_PERIOD_MS = 30_000;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000;
const DEFAULT_MAX_MESSAGE_BYTES = 64 * 1024;
const KNOWN_TYPES = new Set(Object.values(MESSAGE_TYPES));

const MIME_TYPES = Object.freeze({
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.ogg': 'audio/ogg',
  '.otf': 'font/otf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
  '.wasm': 'application/wasm',
  '.webm': 'video/webm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
});

function isOpen(socket) {
  return socket?.readyState === WebSocket.OPEN;
}

function isActive(socket) {
  return (
    socket?.readyState === WebSocket.OPEN ||
    socket?.readyState === WebSocket.CONNECTING
  );
}

function send(socket, message) {
  if (!isOpen(socket)) return;
  try {
    socket.send(JSON.stringify(message), () => {});
  } catch {
    // A concurrent close can make send() throw; the close handler owns cleanup.
  }
}

function sendError(socket, code, message, close = false) {
  send(socket, createError(code, message));
  if (close && isOpen(socket)) socket.close(1008, code);
}

function sendJson(req, res, status, body, headers = {}) {
  if (res.writableEnded) return;
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

function sendApiError(req, res, status, code, message) {
  sendJson(req, res, status, { error: { code, message } });
}

function makeId(prefix) {
  return `${prefix}-${randomBytes(8).toString('base64url')}`;
}

function makeToken() {
  return randomBytes(32).toString('base64url');
}

function makeRoomCode(rooms) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    let code = '';
    for (let index = 0; index < ROOM_CODE_LENGTH; index += 1) {
      code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  throw new Error('Unable to allocate a unique room code');
}

const VIRTUAL_INTERFACE_PATTERN = /vEthernet|VMware|VirtualBox|Hyper-V|WSL|Default Switch|TAP|TUN|Loopback|Bluetooth|VPN|NAT/i;

export function selectLanAddress(interfaces) {
  const candidates = Object.entries(interfaces).flatMap(([name, addresses]) => (addresses ?? [])
    .filter((address) => (address.family === 'IPv4' || address.family === 4) && !address.internal)
    .map((address) => ({ name, address: address.address, virtual: VIRTUAL_INTERFACE_PATTERN.test(name) })));
  return candidates.find((candidate) => !candidate.virtual)?.address || candidates[0]?.address || null;
}

/** Return a physical LAN IPv4 address when available, avoiding VM/WSL adapters. */
export function getLanAddress() {
  return selectLanAddress(os.networkInterfaces());
}

function makeJoinUrl(req, code, port) {
  const fallbackHost = `127.0.0.1:${port}`;
  let url;
  try {
    url = new URL(`http://${req.headers.host || fallbackHost}`);
  } catch {
    url = new URL(`http://${fallbackHost}`);
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (
    hostname === '0.0.0.0' ||
    hostname === '::' ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1'
  ) {
    url.hostname = getLanAddress() ?? '127.0.0.1';
  }
  if (!url.port && port !== 80) url.port = String(port);
  url.pathname = '/';
  url.search = new URLSearchParams({ room: code }).toString();
  url.hash = '';
  return url.toString();
}

function createRoom(code) {
  return {
    code,
    hostToken: makeToken(),
    hostClientId: makeId('host'),
    guestToken: null,
    guestClientId: null,
    hostSocket: null,
    guestSocket: null,
    hostHasConnected: false,
    guestHasConnected: false,
    hostGraceTimer: null,
    guestGraceTimer: null,
    latestSnapshot: null,
    lastInputSequence: -1,
    closed: false,
  };
}

function staticFilePath(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return { error: 400 };
  }
  if (decoded.includes('\0')) return { error: 400 };

  const relative = decoded.replace(/^[/\\]+/, '') || 'index.html';
  let filePath = path.resolve(root, relative);
  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    return { error: 403 };
  }
  if (filePath === root) filePath = path.join(root, 'index.html');
  return { filePath };
}

async function serveStatic(req, res, root, pathname) {
  const resolved = staticFilePath(root, pathname);
  if (resolved.error) {
    sendApiError(req, res, resolved.error, 'invalid-path', 'Invalid static file path');
    return;
  }

  try {
    let filePath = resolved.filePath;
    let fileStat = await stat(filePath);
    if (fileStat.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      fileStat = await stat(filePath);
    }
    if (!fileStat.isFile()) {
      sendApiError(req, res, 404, 'not-found', 'Static file not found');
      return;
    }

    const data = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
      sendApiError(req, res, 404, 'not-found', 'Static file not found');
    } else {
      sendApiError(req, res, 500, 'static-error', 'Unable to read static file');
    }
  }
}

/**
 * Create and start a LAN room server. Importing this module has no side effects;
 * calling this function listens, and the CLI entry point calls it directly.
 *
 * @returns {Promise<{server: import('node:http').Server, host: string, port: number, close: () => Promise<void>}>}
 */
export async function createNetworkServer({
  host = '0.0.0.0',
  port = 4173,
  directory = 'dist',
  gracePeriodMs = DEFAULT_GRACE_PERIOD_MS,
  heartbeatIntervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS,
  maxMessageBytes = DEFAULT_MAX_MESSAGE_BYTES,
} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new RangeError('port must be an integer from 0 to 65535');
  }
  if (!Number.isFinite(gracePeriodMs) || gracePeriodMs < 0) {
    throw new RangeError('gracePeriodMs must be a non-negative number');
  }
  if (!Number.isSafeInteger(maxMessageBytes) || maxMessageBytes < 1) {
    throw new RangeError('maxMessageBytes must be a positive integer');
  }

  const root = path.resolve(directory);
  const rooms = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: maxMessageBytes });
  let closing = false;
  let closePromise = null;

  function clearGraceTimer(room, role) {
    const key = `${role}GraceTimer`;
    if (room[key]) clearTimeout(room[key]);
    room[key] = null;
  }

  function closeRoom(room, reason) {
    if (room.closed) return;
    room.closed = true;
    clearGraceTimer(room, 'host');
    clearGraceTimer(room, 'guest');
    rooms.delete(room.code);

    const notification = createMessage(MESSAGE_TYPES.ROOM_CLOSED, { reason });
    send(room.hostSocket, notification);
    send(room.guestSocket, notification);
    if (isOpen(room.hostSocket)) room.hostSocket.close(1000, reason);
    if (isOpen(room.guestSocket)) room.guestSocket.close(1000, reason);
  }

  function scheduleGraceTimeout(room, role) {
    clearGraceTimer(room, role);
    const socketKey = `${role}Socket`;
    room[`${role}GraceTimer`] = setTimeout(() => {
      room[`${role}GraceTimer`] = null;
      if (!room.closed && !isOpen(room[socketKey])) {
        closeRoom(room, `${role}-disconnected`);
      }
    }, gracePeriodMs);
  }

  function authenticate(socket, req) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const code = (url.searchParams.get('room') ?? '').toUpperCase();
    const role = url.searchParams.get('role');
    const token = url.searchParams.get('token') ?? '';
    const room = rooms.get(code);

    if (!isValidRoomCode(code) || !room) {
      sendError(socket, ERROR_CODES.ROOM_NOT_FOUND, 'Room does not exist', true);
      return null;
    }
    if (role !== 'host' && role !== 'guest') {
      sendError(socket, ERROR_CODES.INVALID_ROLE, 'Role must be host or guest', true);
      return null;
    }
    if (role === 'guest' && !room.guestToken) {
      sendError(socket, ERROR_CODES.GUEST_NOT_JOINED, 'Guest has not joined this room', true);
      return null;
    }

    const expectedToken = role === 'host' ? room.hostToken : room.guestToken;
    if (token !== expectedToken) {
      sendError(socket, ERROR_CODES.INVALID_TOKEN, 'Invalid room credentials', true);
      return null;
    }

    const socketKey = `${role}Socket`;
    if (isActive(room[socketKey])) {
      if (url.searchParams.get('reconnect') === '1') {
        room[socketKey].close(1000, 'reconnect-replaced');
      } else {
        sendError(socket, ERROR_CODES.DUPLICATE_ROLE, `${role} is already connected`, true);
        return null;
      }
    }
    return { room, role, code };
  }

  function handleClientMessage(room, role, socket, data, isBinary) {
    if (room.closed || room[`${role}Socket`] !== socket) return;
    if (isBinary) {
      sendError(socket, ERROR_CODES.BINARY_NOT_SUPPORTED, 'Binary messages are not supported');
      return;
    }

    let message;
    try {
      message = parseMessage(data.toString('utf8'));
    } catch (error) {
      sendError(
        socket,
        error?.code ?? ERROR_CODES.INVALID_MESSAGE,
        error?.message ?? 'Invalid protocol message',
      );
      return;
    }

    if (!KNOWN_TYPES.has(message.type)) {
      sendError(socket, ERROR_CODES.UNKNOWN_TYPE, `Unknown message type: ${message.type}`);
      return;
    }
    if (!validateMessage(message)) {
      sendError(socket, ERROR_CODES.INVALID_MESSAGE, 'Message fields are invalid');
      return;
    }

    if (role === 'host' && message.type === MESSAGE_TYPES.SNAPSHOT) {
      const snapshot = createSnapshot(message.revision, message.state);
      room.latestSnapshot = snapshot;
      send(room.guestSocket, snapshot);
      return;
    }

    if (role === 'guest' && message.type === MESSAGE_TYPES.INPUT) {
      if (message.sequence <= room.lastInputSequence) return;
      room.lastInputSequence = message.sequence;
      send(room.hostSocket, createMessage(MESSAGE_TYPES.INPUT, {
        action: message.action,
        payload: message.payload,
        sequence: message.sequence,
        at: message.at,
      }));
      return;
    }

    if (role === 'host' && message.type === MESSAGE_TYPES.CLOSE_ROOM) {
      closeRoom(room, 'host-closed');
      return;
    }

    sendError(socket, ERROR_CODES.NOT_ALLOWED, `${role} cannot send ${message.type}`);
  }

  wss.on('connection', (socket, req) => {
    socket.isAlive = true;
    socket.on('pong', () => {
      socket.isAlive = true;
    });
    socket.on('error', () => {});

    const auth = authenticate(socket, req);
    if (!auth) return;
    const { room, role, code } = auth;
    const socketKey = `${role}Socket`;
    const hasConnectedKey = `${role}HasConnected`;
    const reconnecting = room[hasConnectedKey];

    clearGraceTimer(room, role);
    room[socketKey] = socket;
    room[hasConnectedKey] = true;
    const clientId = role === 'host' ? room.hostClientId : room.guestClientId;

    send(socket, createMessage(MESSAGE_TYPES.WELCOME, {
      role,
      clientId,
      code,
      reconnecting,
      hasSnapshot: Boolean(room.latestSnapshot),
      joinUrl: room.joinUrl || null,
      qr: room.qr || null,
    }));

    if (role === 'host') {
      if (isOpen(room.guestSocket)) {
        send(socket, createMessage(MESSAGE_TYPES.GUEST_STATUS, {
          status: 'joined',
          clientId: room.guestClientId,
          reconnecting: false,
        }));
        send(room.guestSocket, createMessage(MESSAGE_TYPES.HOST_STATUS, {
          status: 'joined',
        }));
      }
    } else {
      if (isOpen(room.hostSocket)) {
        send(room.hostSocket, createMessage(MESSAGE_TYPES.GUEST_STATUS, {
          status: 'joined',
          clientId: room.guestClientId,
          reconnecting,
        }));
        send(socket, createMessage(MESSAGE_TYPES.HOST_STATUS, {
          status: 'joined',
        }));
      }
    }
    if (reconnecting && room.latestSnapshot) send(socket, room.latestSnapshot);

    socket.on('message', (data, isBinary) => {
      handleClientMessage(room, role, socket, data, isBinary);
    });

    socket.on('close', () => {
      // An obsolete socket must never clear a newer reclaimed connection.
      if (room.closed || room[socketKey] !== socket) return;
      room[socketKey] = null;

      if (role === 'host') {
        send(room.guestSocket, createMessage(MESSAGE_TYPES.HOST_STATUS, { status: 'left' }));
      } else {
        send(room.hostSocket, createMessage(MESSAGE_TYPES.GUEST_STATUS, {
          status: 'left',
          clientId: room.guestClientId,
          reconnecting: false,
        }));
      }
      scheduleGraceTimeout(room, role);
    });
  });

  const server = http.createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://localhost');

      if (req.method === 'GET' && url.pathname === '/health') {
        sendJson(req, res, 200, { ok: true });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/rooms') {
        const code = makeRoomCode(rooms);
        const room = createRoom(code);
        rooms.set(code, room);
        const joinUrl = makeJoinUrl(req, code, server.address().port);
        const qr = await QRCode.toDataURL(joinUrl, {
          errorCorrectionLevel: 'M',
          margin: 1,
          width: 256,
        });
        room.joinUrl = joinUrl;
        room.qr = qr;
        sendJson(req, res, 201, {
          code,
          hostToken: room.hostToken,
          joinUrl,
          qr,
          wsUrl: WS_PATH,
        });
        return;
      }

      const joinMatch = /^\/api\/rooms\/([A-Za-z0-9]{6})\/join$/.exec(url.pathname);
      if (req.method === 'POST' && joinMatch) {
        const code = joinMatch[1].toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          sendApiError(req, res, 404, ERROR_CODES.ROOM_NOT_FOUND, 'Room does not exist');
          return;
        }
        if (room.guestToken) {
          sendApiError(req, res, 409, ERROR_CODES.ROOM_FULL, 'Room already has a guest');
          return;
        }

        room.guestToken = makeToken();
        room.guestClientId = makeId('guest');
        sendJson(req, res, 200, {
          code,
          guestToken: room.guestToken,
          clientId: room.guestClientId,
          wsUrl: WS_PATH,
        });
        return;
      }

      if (req.method === 'GET' || req.method === 'HEAD') {
        await serveStatic(req, res, root, url.pathname);
        return;
      }
      sendApiError(req, res, 404, 'not-found', 'Route not found');
    })().catch((error) => {
      if (!res.writableEnded) {
        sendApiError(req, res, 500, 'internal-error', 'Internal server error');
      }
    });
  });

  server.on('upgrade', (req, socket, head) => {
    let pathname;
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== WS_PATH || closing) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (webSocket) => {
      wss.emit('connection', webSocket, req);
    });
  });

  const heartbeat = heartbeatIntervalMs > 0
    ? setInterval(() => {
        for (const socket of wss.clients) {
          if (socket.isAlive === false) {
            socket.terminate();
            continue;
          }
          socket.isAlive = false;
          if (isOpen(socket)) socket.ping();
        }
      }, heartbeatIntervalMs)
    : null;
  heartbeat?.unref();

  try {
    await new Promise((resolve, reject) => {
      const onError = (error) => reject(error);
      server.once('error', onError);
      server.listen(port, host, () => {
        server.off('error', onError);
        resolve();
      });
    });
  } catch (error) {
    if (heartbeat) clearInterval(heartbeat);
    wss.close();
    throw error;
  }

  const actualPort = server.address().port;

  function close() {
    if (closePromise) return closePromise;
    closing = true;
    if (heartbeat) clearInterval(heartbeat);
    for (const room of [...rooms.values()]) closeRoom(room, 'server-shutdown');

    closePromise = (async () => {
      const socketsClosed = new Promise((resolve) => wss.close(resolve));
      const httpClosed = new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections?.();
      });
      await Promise.all([socketsClosed, httpClosed]);
    })();
    return closePromise;
  }

  return { server, host, port: actualPort, close };
}

const isDirectRun = process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const network = await createNetworkServer({
    host: process.env.HOST || '0.0.0.0',
    port: process.env.PORT === undefined ? 4173 : Number(process.env.PORT),
    directory: process.env.STATIC_DIR || 'dist',
  });
  const localHost = network.host === '0.0.0.0' ? getLanAddress() ?? '127.0.0.1' : network.host;
  console.log(`Gold Miner LAN server: http://${localHost}:${network.port}`);
  console.log(`Health check: http://127.0.0.1:${network.port}/health`);

  const shutdown = async () => {
    await network.close();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
