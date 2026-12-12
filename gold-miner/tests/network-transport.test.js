import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createNetworkServer } from '../network-server.mjs';
import {
  LanSession,
  getRequestedNetworkRole,
  getRequestedRoomCode,
} from '../network.js';

const projectDirectory = fileURLToPath(new URL('../', import.meta.url));
const TEST_TIMEOUT_MS = 4_000;

class MemoryStorage {
  constructor() {
    this.values = new Map();
  }

  getItem(key) {
    return this.values.has(String(key)) ? this.values.get(String(key)) : null;
  }

  setItem(key, value) {
    this.values.set(String(key), String(value));
  }

  removeItem(key) {
    this.values.delete(String(key));
  }
}

function recordEvents() {
  const events = {
    welcome: [],
    guestStatus: [],
    hostStatus: [],
    snapshot: [],
    input: [],
    error: [],
    disconnect: [],
    reconnecting: [],
    open: [],
    roomClosed: [],
  };
  return {
    events,
    handlers: {
      onWelcome: (message) => events.welcome.push(message),
      onGuestStatus: (message) => events.guestStatus.push(message),
      onHostStatus: (message) => events.hostStatus.push(message),
      onSnapshot: (message) => events.snapshot.push(message),
      onInput: (message) => events.input.push(message),
      onError: (message) => events.error.push(message),
      onDisconnect: (info) => events.disconnect.push(info),
      onReconnecting: (info) => events.reconnecting.push(info),
      onOpen: (info) => events.open.push(info),
      onRoomClosed: (message) => events.roomClosed.push(message),
    },
  };
}

async function waitFor(check, label, timeoutMs = TEST_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function startServer(t, options = {}) {
  const network = await createNetworkServer({
    host: '127.0.0.1',
    port: 0,
    directory: projectDirectory,
    gracePeriodMs: 5_000,
    heartbeatIntervalMs: 0,
    ...options,
  });
  t.after(() => network.close());
  return {
    network,
    location: { href: `http://127.0.0.1:${network.port}/index.html` },
  };
}

function session(role, recorder, location, storage = new MemoryStorage(), fetchImpl = fetch) {
  return new LanSession(role, recorder.handlers, {
    fetch: fetchImpl,
    WebSocket,
    storage,
    location,
  });
}

async function connectedPair(t) {
  const { network, location } = await startServer(t);
  const hostRecorder = recordEvents();
  const guestRecorder = recordEvents();
  const hostStorage = new MemoryStorage();
  const guestStorage = new MemoryStorage();
  const host = session('host', hostRecorder, location, hostStorage);
  const guest = session('guest', guestRecorder, location, guestStorage);
  t.after(() => {
    guest.close(false);
    host.close(false);
  });

  const room = await host.createRoom();
  await guest.join(room.code);
  await waitFor(
    () => hostRecorder.events.guestStatus.some((message) => message.status === 'joined'),
    'host guest joined status',
  );
  await waitFor(
    () => guestRecorder.events.hostStatus.some((message) => message.status === 'joined'),
    'guest host joined status',
  );
  return {
    network,
    location,
    room,
    host,
    guest,
    hostStorage,
    guestStorage,
    hostRecorder,
    guestRecorder,
  };
}

test('URL room and join queries request guest mode only with a valid code', () => {
  assert.equal(getRequestedRoomCode({ search: '?room=ab2def' }), 'AB2DEF');
  assert.equal(getRequestedRoomCode({ search: '?join=ABCD23' }), 'ABCD23');
  assert.equal(getRequestedRoomCode({ search: '?room=invalid&join=ABCD23' }), 'ABCD23');
  assert.equal(getRequestedRoomCode({ search: '?room=ABCO12' }), null);
  assert.equal(getRequestedRoomCode({ search: '?room=ABCD2' }), null);
  assert.equal(getRequestedRoomCode({ search: '' }), null);
  assert.equal(getRequestedNetworkRole({ search: '?room=ABCD23' }), 'guest');
  assert.equal(getRequestedNetworkRole({ search: '?join=ABCD23' }), 'guest');
  assert.equal(getRequestedNetworkRole({ search: '?room=bad' }), null);
});

test('host and guest create/join, exchange increasing input and host snapshots', async (t) => {
  const {
    room,
    host,
    guest,
    hostStorage,
    guestStorage,
    hostRecorder,
    guestRecorder,
  } = await connectedPair(t);

  assert.equal(host.role, 'host');
  assert.equal(guest.role, 'guest');
  assert.equal(host.code, room.code);
  assert.equal(guest.code, room.code);
  assert.equal(host.roomInfo.hostToken, room.hostToken);
  assert.match(room.joinUrl, new RegExp(`room=${room.code}$`));
  assert.match(room.qr, /^data:image\/png;base64,/);
  assert.equal(host.connected, true);
  assert.equal(guest.connected, true);
  assert.equal(host.reconnecting, false);
  assert.equal(guest.sequence, 0);
  assert.equal(hostRecorder.events.open[0].reconnecting, false);
  assert.equal(guestRecorder.events.open[0].reconnecting, false);

  await waitFor(() => hostRecorder.events.welcome.length === 1, 'host welcome');
  await waitFor(() => guestRecorder.events.welcome.length === 1, 'guest welcome');
  assert.equal(hostRecorder.events.welcome[0].role, 'host');
  assert.equal(guestRecorder.events.welcome[0].role, 'guest');
  assert.equal(guestRecorder.events.welcome[0].clientId, guest.roomInfo.clientId);

  const hostKey = [...hostStorage.values.keys()].find((key) => key.includes(room.code));
  const guestKey = [...guestStorage.values.keys()].find((key) => key.includes(room.code));
  assert.ok(hostKey?.includes('host'));
  assert.ok(guestKey?.includes('guest'));
  assert.equal(hostStorage.getItem(hostKey), room.hostToken);
  assert.equal(guestStorage.getItem(guestKey), guest.roomInfo.guestToken);

  const first = guest.sendInput('drop', { angle: 15 });
  const second = guest.sendInput('drop', { angle: 16 });
  assert.equal(first.sequence, 0);
  assert.equal(second.sequence, 1);
  assert.equal(guest.sequence, 2);
  await waitFor(() => hostRecorder.events.input.length === 2, 'two forwarded inputs');
  assert.deepEqual(
    hostRecorder.events.input.map(({ action, payload, sequence }) => ({ action, payload, sequence })),
    [
      { action: 'drop', payload: { angle: 15 }, sequence: 0 },
      { action: 'drop', payload: { angle: 16 }, sequence: 1 },
    ],
  );

  const snapshot = host.sendSnapshot(7, { score: 120, items: ['gold'] });
  assert.equal(snapshot.revision, 7);
  await waitFor(() => guestRecorder.events.snapshot.length === 1, 'forwarded snapshot');
  assert.deepEqual(guestRecorder.events.snapshot[0], snapshot);
  assert.throws(
    () => guest.sendSnapshot(8, {}),
    (error) => error.code === 'not-allowed',
  );
});

test('an interrupted guest reconnects with its token and preserves input sequence', async (t) => {
  const {
    guest,
    host,
    guestRecorder,
    hostRecorder,
  } = await connectedPair(t);

  guest.sendInput('before-reconnect', { value: 1 });
  await waitFor(() => hostRecorder.events.input.length === 1, 'initial input');
  host.sendSnapshot(3, { score: 30 });
  await waitFor(() => guestRecorder.events.snapshot.length === 1, 'initial snapshot');

  const token = guest.roomInfo.guestToken;
  assert.equal(typeof guest._socket?.terminate, 'function');
  guest._socket.terminate();

  await waitFor(() => guestRecorder.events.reconnecting.length === 1, 'reconnect schedule');
  assert.deepEqual(
    {
      attempt: guestRecorder.events.reconnecting[0].attempt,
      delay: guestRecorder.events.reconnecting[0].delay,
    },
    { attempt: 1, delay: 1_000 },
  );
  assert.equal(guest.connected, false);
  assert.equal(guest.reconnecting, true);

  await waitFor(() => guestRecorder.events.open.length === 2, 'reconnected open');
  await waitFor(() => guestRecorder.events.welcome.length === 2, 'reconnected welcome');
  await waitFor(() => guestRecorder.events.snapshot.length === 2, 'replayed snapshot');
  assert.equal(guestRecorder.events.open[1].reconnecting, true);
  assert.equal(guestRecorder.events.open[1].attempt, 1);
  assert.equal(guestRecorder.events.welcome[1].reconnecting, true);
  assert.equal(guestRecorder.events.snapshot[1].revision, 3);
  assert.deepEqual(guestRecorder.events.snapshot[1].state, { score: 30 });
  assert.equal(guest.roomInfo.guestToken, token);
  assert.equal(guest.connected, true);
  assert.equal(guest.reconnecting, false);
  assert.equal(guest.sequence, 1);

  const next = guest.sendInput('after-reconnect', { value: 2 });
  assert.equal(next.sequence, 1);
  assert.equal(guest.sequence, 2);
  await waitFor(() => hostRecorder.events.input.length === 2, 'input after reconnect');
  assert.equal(hostRecorder.events.input[1].action, 'after-reconnect');
  assert.equal(hostRecorder.events.input[1].sequence, 1);
});

test('a refreshed guest session reuses sessionStorage instead of joining twice', async (t) => {
  const {
    room,
    guest,
    location,
    guestStorage,
    hostRecorder,
  } = await connectedPair(t);

  const credentials = { ...guest.roomInfo };
  guest.close(false);
  await waitFor(
    () => hostRecorder.events.guestStatus.some((message) => message.status === 'left'),
    'old guest socket cleanup',
  );

  const refreshedRecorder = recordEvents();
  let joinRequests = 0;
  const countingFetch = (url, options) => {
    if (String(url).includes('/join')) joinRequests += 1;
    return fetch(url, options);
  };
  const refreshed = session('guest', refreshedRecorder, location, guestStorage, countingFetch);
  t.after(() => refreshed.close(false));
  const info = await refreshed.join(room.code);

  assert.equal(joinRequests, 0);
  assert.equal(info.guestToken, credentials.guestToken);
  assert.equal(refreshed.connected, true);
  await waitFor(() => refreshedRecorder.events.welcome.length === 1, 'refreshed welcome');
  assert.equal(refreshedRecorder.events.welcome[0].clientId, credentials.clientId);
  assert.equal(refreshedRecorder.events.welcome[0].reconnecting, true);
});

test('invalid saved credentials report a terminal error without reconnecting', async (t) => {
  const { room, location } = await connectedPair(t);
  const recorder = recordEvents();
  const storage = new MemoryStorage();
  storage.setItem(`gold-miner:lan:${room.code}:guest`, 'wrong-token');
  const invalid = session('guest', recorder, location, storage);
  t.after(() => invalid.close(false));

  await invalid.join(room.code);
  await waitFor(() => recorder.events.error.length === 1, 'invalid token error');
  await waitFor(() => recorder.events.disconnect.length === 1, 'invalid token disconnect');
  assert.equal(recorder.events.error[0].code, 'invalid-token');
  assert.equal(invalid.connected, false);
  assert.equal(invalid.reconnecting, false);
  assert.equal(recorder.events.reconnecting.length, 0);
});
