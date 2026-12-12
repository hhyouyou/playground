import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ERROR_CODES,
  MESSAGE_TYPES,
  PROTOCOL_VERSION,
  ProtocolError,
  createError,
  createInput,
  createMessage,
  createSnapshot,
  isValidRoomCode,
  parseMessage,
  stringifyMessage,
  validateMessage,
} from '../network-protocol.js';

test('message constructors create versioned messages with protected envelopes', () => {
  assert.equal(PROTOCOL_VERSION, 1);
  assert.deepEqual(createMessage(MESSAGE_TYPES.CLOSE_ROOM), {
    v: 1,
    type: 'close-room',
  });
  assert.deepEqual(createMessage(MESSAGE_TYPES.CLOSE_ROOM, { v: 99, type: 'input' }), {
    v: 1,
    type: 'close-room',
  });

  const snapshot = createSnapshot(7, { score: 120, items: [] });
  assert.deepEqual(snapshot, {
    v: 1,
    type: 'snapshot',
    revision: 7,
    state: { score: 120, items: [] },
  });
  assert.equal(validateMessage(snapshot), true);

  const input = createInput('drop-hook', { angle: 30 }, 0, 1234);
  assert.deepEqual(input, {
    v: 1,
    type: 'input',
    action: 'drop-hook',
    payload: { angle: 30 },
    sequence: 0,
    at: 1234,
  });
  assert.equal(validateMessage(input), true);
  assert.equal(validateMessage(createError('bad-input', 'Bad input')), true);
});

test('validation rejects malformed versions, snapshots, inputs, and statuses', () => {
  assert.equal(validateMessage(null), false);
  assert.equal(validateMessage([]), false);
  assert.equal(validateMessage({ v: 2, type: 'snapshot', revision: 1, state: {} }), false);
  assert.equal(validateMessage({ v: 1, type: 'future-message' }), false);
  assert.equal(validateMessage({ v: 1, type: 'snapshot', revision: -1, state: {} }), false);
  assert.equal(validateMessage({ v: 1, type: 'snapshot', revision: 1 }), false);
  assert.equal(validateMessage(createInput('move', null, 1.5, 1)), false);
  assert.equal(validateMessage(createInput('', null, 1, 1)), false);
  assert.equal(validateMessage(createInput('move', null, 1, Number.NaN)), false);
  assert.equal(validateMessage({ v: 1, type: 'input', action: 'move', at: 1 }), false);
  assert.equal(validateMessage({
    v: 1,
    type: 'guest-status',
    status: 'left',
    clientId: 'guest-1',
    reconnecting: false,
  }), true);
  assert.equal(validateMessage({
    v: 1,
    type: 'guest-status',
    status: 'unknown',
    clientId: 'guest-1',
    reconnecting: false,
  }), false);
});

test('parseMessage distinguishes invalid JSON from an invalid envelope', () => {
  assert.deepEqual(parseMessage('{"v":1,"type":"future-message"}'), {
    v: 1,
    type: 'future-message',
  });
  assert.throws(
    () => parseMessage('{'),
    (error) => error instanceof ProtocolError && error.code === ERROR_CODES.INVALID_JSON,
  );
  assert.throws(
    () => parseMessage('{"v":2,"type":"input"}'),
    (error) => error instanceof ProtocolError && error.code === ERROR_CODES.INVALID_MESSAGE,
  );
  assert.throws(
    () => parseMessage('[]'),
    (error) => error instanceof ProtocolError && error.code === ERROR_CODES.INVALID_MESSAGE,
  );
});

test('stringifyMessage round-trips valid messages and rejects invalid fields', () => {
  const snapshot = createSnapshot(0, null);
  assert.deepEqual(parseMessage(stringifyMessage(snapshot)), snapshot);
  assert.throws(
    () => stringifyMessage({ v: 1, type: 'snapshot', revision: 0 }),
    (error) => error instanceof ProtocolError && error.code === ERROR_CODES.INVALID_MESSAGE,
  );
});

test('room codes exclude ambiguous characters', () => {
  assert.equal(isValidRoomCode('ABCD23'), true);
  assert.equal(isValidRoomCode('AB2DEF'), true);
  assert.equal(isValidRoomCode('ABCD2'), false);
  assert.equal(isValidRoomCode('ABCO12'), false);
  assert.equal(isValidRoomCode('ABCI12'), false);
  assert.equal(isValidRoomCode('abcd23'), false);
});
