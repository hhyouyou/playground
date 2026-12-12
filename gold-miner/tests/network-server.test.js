import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createNetworkServer, getLanAddress, selectLanAddress } from '../network-server.mjs';
import {
  MESSAGE_TYPES,
  createInput,
  createMessage,
  createSnapshot,
} from '../network-protocol.js';

const projectDirectory = fileURLToPath(new URL('../', import.meta.url));
const TEST_TIMEOUT_MS = 1_500;

function withTimeout(promise, label, timeoutMs = TEST_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

class TestClient {
  constructor(url) {
    this.url = url;
    this.ws = new WebSocket(url);
    this.inbox = [];
    this.waiters = [];
    this.closeCode = null;
    this.ws.on('error', () => {});
    this.opened = new Promise((resolve, reject) => {
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
    });
    this.closed = new Promise((resolve) => {
      this.ws.once('close', (code) => {
        this.closeCode = code;
        resolve(code);
      });
    });
    this.ws.on('message', (data) => {
      const message = JSON.parse(data.toString('utf8'));
      const waiterIndex = this.waiters.findIndex((waiter) => waiter.predicate(message));
      if (waiterIndex === -1) {
        this.inbox.push(message);
        return;
      }
      const [waiter] = this.waiters.splice(waiterIndex, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    });
  }

  next(typeOrPredicate = null, label = null) {
    const predicate = typeof typeOrPredicate === 'function'
      ? typeOrPredicate
      : typeOrPredicate
        ? (message) => message.type === typeOrPredicate
        : () => true;
    const description = label ?? (typeof typeOrPredicate === 'string' ? typeOrPredicate : 'message');
    const queuedIndex = this.inbox.findIndex(predicate);
    if (queuedIndex !== -1) {
      return Promise.resolve(this.inbox.splice(queuedIndex, 1)[0]);
    }

    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, timer: null };
      waiter.timer = setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index !== -1) this.waiters.splice(index, 1);
        reject(new Error(`Timed out waiting for ${description} on ${this.url}`));
      }, TEST_TIMEOUT_MS);
      this.waiters.push(waiter);
    });
  }

  send(message) {
    this.ws.send(typeof message === 'string' || Buffer.isBuffer(message)
      ? message
      : JSON.stringify(message));
  }

  async close() {
    if (this.ws.readyState === WebSocket.CLOSED) return this.closeCode;
    if (this.ws.readyState === WebSocket.CONNECTING) this.ws.terminate();
    else if (this.ws.readyState === WebSocket.OPEN) this.ws.close();
    return withTimeout(this.closed, `close of ${this.url}`);
  }
}

async function startServer(t, options = {}) {
  const network = await createNetworkServer({
    host: '127.0.0.1',
    port: 0,
    directory: projectDirectory,
    gracePeriodMs: 100,
    heartbeatIntervalMs: 0,
    ...options,
  });
  t.after(() => network.close());
  return network;
}

async function api(network, pathname) {
  const response = await fetch(`http://127.0.0.1:${network.port}${pathname}`, {
    method: 'POST',
  });
  const body = await response.json();
  return { response, body };
}

async function createRoom(network) {
  const { response, body } = await api(network, '/api/rooms');
  assert.equal(response.status, 201, JSON.stringify(body));
  return body;
}

async function joinRoom(network, code) {
  const { response, body } = await api(network, `/api/rooms/${code}/join`);
  assert.equal(response.status, 200, JSON.stringify(body));
  return body;
}

async function openClient(t, network, { code, role, token, reconnect = false }) {
  const query = new URLSearchParams({ room: code ?? '', role: role ?? '', token: token ?? '' });
  if (reconnect) query.set('reconnect', '1');
  const client = new TestClient(`ws://127.0.0.1:${network.port}/ws?${query}`);
  t.after(() => client.close());
  await withTimeout(client.opened, `WebSocket open for ${role}`);
  return client;
}

async function connectedRoom(t, network) {
  const room = await createRoom(network);
  const guestCredentials = await joinRoom(network, room.code);
  const host = await openClient(t, network, {
    code: room.code,
    role: 'host',
    token: room.hostToken,
  });
  const hostWelcome = await host.next(MESSAGE_TYPES.WELCOME);
  assert.equal(hostWelcome.reconnecting, false);

  const guest = await openClient(t, network, {
    code: room.code,
    role: 'guest',
    token: guestCredentials.guestToken,
  });
  const guestWelcome = await guest.next(MESSAGE_TYPES.WELCOME);
  assert.equal(guestWelcome.reconnecting, false);
  assert.equal(guestWelcome.clientId, guestCredentials.clientId);
  await host.next(MESSAGE_TYPES.GUEST_STATUS);
  await guest.next(MESSAGE_TYPES.HOST_STATUS);
  return { room, guestCredentials, host, guest };
}

test('LAN address selection prefers a physical adapter over VM and loopback interfaces', () => {
  const interfaces = {
    'vEthernet (Default Switch)': [{ address: '192.168.208.1', family: 'IPv4', internal: false }],
    '以太网': [{ address: '192.168.5.11', family: 'IPv4', internal: false }],
    'Loopback Pseudo-Interface': [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
  };
  assert.equal(selectLanAddress(interfaces), '192.168.5.11');
  assert.equal(selectLanAddress({ Loopback: [{ address: '127.0.0.1', family: 'IPv4', internal: true }] }), null);
});

test('health, static files, safe paths, and room creation/join APIs', async (t) => {
  const network = await startServer(t);

  const health = await fetch(`http://127.0.0.1:${network.port}/health`);
  assert.equal(health.status, 200);
  assert.match(health.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await health.json(), { ok: true });

  const staticResponse = await fetch(`http://127.0.0.1:${network.port}/index.html`);
  assert.equal(staticResponse.status, 200);
  assert.match(staticResponse.headers.get('content-type'), /text\/html/);
  assert.match(await staticResponse.text(), /<html/i);

  const traversal = await fetch(
    `http://127.0.0.1:${network.port}/%2e%2e%2fnetwork-server.mjs`,
  );
  assert.equal(traversal.status, 403);

  const room = await createRoom(network);
  assert.match(room.code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  assert.ok(room.hostToken.length >= 32);
  assert.equal(room.wsUrl, '/ws');
  assert.equal(room.joinUrl, `http://${getLanAddress() ?? '127.0.0.1'}:${network.port}/?room=${room.code}`);
  assert.match(room.qr, /^data:image\/png;base64,[A-Za-z0-9+/=]+$/);
  const png = Buffer.from(room.qr.split(',')[1], 'base64');
  assert.equal(png.subarray(1, 4).toString(), 'PNG');

  const guest = await joinRoom(network, room.code);
  assert.equal(guest.code, room.code);
  assert.ok(guest.guestToken.length >= 32);
  assert.ok(guest.clientId.startsWith('guest-'));
  assert.equal(guest.wsUrl, '/ws');

  const duplicate = await api(network, `/api/rooms/${room.code}/join`);
  assert.equal(duplicate.response.status, 409);
  assert.equal(duplicate.body.error.code, 'room-full');

  const missingCode = room.code === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA';
  const missing = await api(network, `/api/rooms/${missingCode}/join`);
  assert.equal(missing.response.status, 404);
  assert.equal(missing.body.error.code, 'room-not-found');
});

test('WebSocket role, room, and token authentication return explicit errors', async (t) => {
  const network = await startServer(t, { gracePeriodMs: 500 });
  const room = await createRoom(network);

  const missing = await openClient(t, network, {
    code: 'AAAAAA', role: 'host', token: room.hostToken,
  });
  assert.equal((await missing.next(MESSAGE_TYPES.ERROR)).code, 'room-not-found');

  const badRole = await openClient(t, network, {
    code: room.code, role: 'player', token: room.hostToken,
  });
  assert.equal((await badRole.next(MESSAGE_TYPES.ERROR)).code, 'invalid-role');

  const badHostToken = await openClient(t, network, {
    code: room.code, role: 'host', token: 'wrong',
  });
  assert.equal((await badHostToken.next(MESSAGE_TYPES.ERROR)).code, 'invalid-token');

  const earlyGuest = await openClient(t, network, {
    code: room.code, role: 'guest', token: 'wrong',
  });
  assert.equal((await earlyGuest.next(MESSAGE_TYPES.ERROR)).code, 'guest-not-joined');

  const guestCredentials = await joinRoom(network, room.code);
  const badGuestToken = await openClient(t, network, {
    code: room.code, role: 'guest', token: room.hostToken,
  });
  assert.equal((await badGuestToken.next(MESSAGE_TYPES.ERROR)).code, 'invalid-token');

  const host = await openClient(t, network, {
    code: room.code, role: 'host', token: room.hostToken,
  });
  const welcome = await host.next(MESSAGE_TYPES.WELCOME);
  assert.equal(welcome.role, 'host');
  assert.equal(welcome.code, room.code);
  assert.equal(welcome.reconnecting, false);

  const guest = await openClient(t, network, {
    code: room.code, role: 'guest', token: guestCredentials.guestToken,
  });
  assert.equal((await guest.next(MESSAGE_TYPES.WELCOME)).role, 'guest');
  await host.next(MESSAGE_TYPES.GUEST_STATUS);

  const duplicateHost = await openClient(t, network, {
    code: room.code, role: 'host', token: room.hostToken,
  });
  assert.equal((await duplicateHost.next(MESSAGE_TYPES.ERROR)).code, 'duplicate-role');
  assert.equal(await withTimeout(duplicateHost.closed, 'duplicate host close'), 1008);

  const duplicateGuest = await openClient(t, network, {
    code: room.code, role: 'guest', token: guestCredentials.guestToken,
  });
  assert.equal((await duplicateGuest.next(MESSAGE_TYPES.ERROR)).code, 'duplicate-role');
  assert.equal(host.ws.readyState, WebSocket.OPEN);
  assert.equal(guest.ws.readyState, WebSocket.OPEN);
});

test('valid reconnect replaces a stale socket without closing the new session', async (t) => {
  const network = await startServer(t);
  const { room, guestCredentials, host, guest } = await connectedRoom(t, network);
  const replacement = await openClient(t, network, {
    code: room.code,
    role: 'guest',
    token: guestCredentials.guestToken,
    reconnect: true,
  });
  const welcome = await replacement.next(MESSAGE_TYPES.WELCOME);
  assert.equal(welcome.reconnecting, true);
  assert.equal(await withTimeout(guest.closed, 'stale guest close'), 1000);
  host.send(createSnapshot(42, { level: 2, score: 99 }));
  assert.equal((await replacement.next(MESSAGE_TYPES.SNAPSHOT)).revision, 42);
  assert.equal(replacement.ws.readyState, WebSocket.OPEN);
  assert.equal(host.ws.readyState, WebSocket.OPEN);
});

test('host snapshots forward and the latest snapshot is replayed on guest reconnect', async (t) => {
  const network = await startServer(t, { gracePeriodMs: 500 });
  const { room, guestCredentials, host, guest } = await connectedRoom(t, network);

  host.send(createSnapshot(1, { score: 10, level: 1, items: ['gold'] }));
  const forwarded = await guest.next(MESSAGE_TYPES.SNAPSHOT);
  assert.deepEqual(forwarded, {
    v: 1,
    type: 'snapshot',
    revision: 1,
    state: { score: 10, level: 1, items: ['gold'] },
  });

  await guest.close();
  const left = await host.next(MESSAGE_TYPES.GUEST_STATUS);
  assert.equal(left.status, 'left');
  assert.equal(left.clientId, guestCredentials.clientId);
  assert.equal(left.reconnecting, false);

  host.send(createSnapshot(2, { score: 25, level: 2, items: ['diamond'] }));
  const reconnected = await openClient(t, network, {
    code: room.code,
    role: 'guest',
    token: guestCredentials.guestToken,
  });
  const welcome = await reconnected.next(MESSAGE_TYPES.WELCOME);
  assert.equal(welcome.reconnecting, true);
  assert.equal(welcome.clientId, guestCredentials.clientId);
  const replayed = await reconnected.next(MESSAGE_TYPES.SNAPSHOT);
  assert.equal(replayed.revision, 2);
  assert.deepEqual(replayed.state, { score: 25, level: 2, items: ['diamond'] });

  const joined = await host.next(MESSAGE_TYPES.GUEST_STATUS);
  assert.equal(joined.status, 'joined');
  assert.equal(joined.reconnecting, true);
});

test('guest input is forwarded only when sequence is strictly increasing', async (t) => {
  const network = await startServer(t, { gracePeriodMs: 500 });
  const { host, guest } = await connectedRoom(t, network);

  guest.send(createInput('drop', { angle: 15 }, 0, 100));
  guest.send(createInput('drop', { angle: 16 }, 1, 101));
  guest.send(createInput('drop-duplicate', { angle: 16 }, 1, 102));
  guest.send(createInput('drop-stale', { angle: 15 }, 0, 103));
  guest.send(createInput('drop', { angle: 17 }, 2, 104));

  const first = await host.next();
  const second = await host.next();
  const third = await host.next();
  assert.deepEqual([first.sequence, second.sequence, third.sequence], [0, 1, 2]);
  assert.deepEqual(
    [first.action, second.action, third.action],
    ['drop', 'drop', 'drop'],
  );
  assert.deepEqual(third, {
    v: 1,
    type: 'input',
    action: 'drop',
    payload: { angle: 17 },
    sequence: 2,
    at: 104,
  });
});

test('host and guest disconnects notify the peer and host can reclaim with its token', async (t) => {
  const network = await startServer(t, { gracePeriodMs: 500 });
  const { room, host, guest } = await connectedRoom(t, network);

  await host.close();
  assert.deepEqual(await guest.next(MESSAGE_TYPES.HOST_STATUS), {
    v: 1,
    type: 'host-status',
    status: 'left',
  });

  const reconnectedHost = await openClient(t, network, {
    code: room.code,
    role: 'host',
    token: room.hostToken,
  });
  assert.equal((await reconnectedHost.next(MESSAGE_TYPES.WELCOME)).reconnecting, true);
  assert.deepEqual(await guest.next(MESSAGE_TYPES.HOST_STATUS), {
    v: 1,
    type: 'host-status',
    status: 'joined',
  });
  const currentGuest = await reconnectedHost.next(MESSAGE_TYPES.GUEST_STATUS);
  assert.equal(currentGuest.status, 'joined');

  await guest.close();
  const guestLeft = await reconnectedHost.next(MESSAGE_TYPES.GUEST_STATUS);
  assert.equal(guestLeft.status, 'left');
  assert.equal(guestLeft.reconnecting, false);
});

test('disconnect grace timeout closes the room and invalidates future joins', async (t) => {
  const network = await startServer(t, { gracePeriodMs: 40 });
  const { room, host, guest } = await connectedRoom(t, network);

  await host.close();
  assert.equal((await guest.next(MESSAGE_TYPES.HOST_STATUS)).status, 'left');
  const closed = await guest.next(MESSAGE_TYPES.ROOM_CLOSED);
  assert.equal(closed.reason, 'host-disconnected');
  assert.equal(await withTimeout(guest.closed, 'guest close after grace timeout'), 1000);

  const join = await api(network, `/api/rooms/${room.code}/join`);
  assert.equal(join.response.status, 404);
  assert.equal(join.body.error.code, 'room-not-found');
});

test('host close-room closes both peers and removes the room', async (t) => {
  const network = await startServer(t, { gracePeriodMs: 500 });
  const { room, host, guest } = await connectedRoom(t, network);

  host.send(createMessage(MESSAGE_TYPES.CLOSE_ROOM));
  assert.equal((await host.next(MESSAGE_TYPES.ROOM_CLOSED)).reason, 'host-closed');
  assert.equal((await guest.next(MESSAGE_TYPES.ROOM_CLOSED)).reason, 'host-closed');
  assert.equal(await withTimeout(host.closed, 'host close-room close'), 1000);
  assert.equal(await withTimeout(guest.closed, 'guest close-room close'), 1000);
  assert.equal((await api(network, `/api/rooms/${room.code}/join`)).response.status, 404);
});

test('invalid JSON, envelopes, roles, binary data, and oversized messages are rejected', async (t) => {
  const network = await startServer(t, {
    gracePeriodMs: 500,
    maxMessageBytes: 512,
  });
  const { host, guest } = await connectedRoom(t, network);

  guest.send('{');
  assert.equal((await guest.next(MESSAGE_TYPES.ERROR)).code, 'invalid-json');

  guest.send({ v: 2, type: 'input' });
  assert.equal((await guest.next(MESSAGE_TYPES.ERROR)).code, 'invalid-message');

  guest.send({ v: 1, type: 'future-message' });
  assert.equal((await guest.next(MESSAGE_TYPES.ERROR)).code, 'unknown-type');

  guest.send({ v: 1, type: 'input', action: 'drop', sequence: 1, at: 1 });
  assert.equal((await guest.next(MESSAGE_TYPES.ERROR)).code, 'invalid-message');

  guest.send(createSnapshot(1, { hackedScore: 999999 }));
  assert.equal((await guest.next(MESSAGE_TYPES.ERROR)).code, 'not-allowed');

  guest.send(createMessage(MESSAGE_TYPES.CLOSE_ROOM));
  assert.equal((await guest.next(MESSAGE_TYPES.ERROR)).code, 'not-allowed');

  host.send({ v: 1, type: 'snapshot', revision: -1, state: {} });
  assert.equal((await host.next(MESSAGE_TYPES.ERROR)).code, 'invalid-message');

  guest.send(Buffer.from([1, 2, 3]));
  assert.equal((await guest.next(MESSAGE_TYPES.ERROR)).code, 'binary-not-supported');

  guest.send('x'.repeat(600));
  assert.equal(await withTimeout(guest.closed, 'oversized message close'), 1009);
});
