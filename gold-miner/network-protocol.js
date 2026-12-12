/**
 * Shared wire protocol for the LAN game server and browser clients.
 * This module deliberately has no Node.js or other runtime dependencies.
 */

export const PROTOCOL_VERSION = 1;
export const WS_PATH = '/ws';
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const MESSAGE_TYPES = Object.freeze({
  WELCOME: 'welcome',
  GUEST_STATUS: 'guest-status',
  HOST_STATUS: 'host-status',
  SNAPSHOT: 'snapshot',
  INPUT: 'input',
  CLOSE_ROOM: 'close-room',
  ROOM_CLOSED: 'room-closed',
  ERROR: 'error',
});

export const ERROR_CODES = Object.freeze({
  INVALID_JSON: 'invalid-json',
  INVALID_MESSAGE: 'invalid-message',
  MESSAGE_TOO_LARGE: 'message-too-large',
  BINARY_NOT_SUPPORTED: 'binary-not-supported',
  ROOM_NOT_FOUND: 'room-not-found',
  ROOM_FULL: 'room-full',
  GUEST_NOT_JOINED: 'guest-not-joined',
  INVALID_ROLE: 'invalid-role',
  INVALID_TOKEN: 'invalid-token',
  DUPLICATE_ROLE: 'duplicate-role',
  UNKNOWN_TYPE: 'unknown-type',
  NOT_ALLOWED: 'not-allowed',
});

const KNOWN_TYPES = new Set(Object.values(MESSAGE_TYPES));
const ROOM_CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

function isSequence(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export class ProtocolError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ProtocolError';
    this.code = code;
  }
}

export function isValidRoomCode(code) {
  return typeof code === 'string' && ROOM_CODE_PATTERN.test(code);
}

/** Construct a v1 message. Fields cannot override the protocol version or type. */
export function createMessage(type, fields = {}) {
  if (!isNonEmptyString(type) || !isRecord(fields)) {
    throw new ProtocolError(
      ERROR_CODES.INVALID_MESSAGE,
      'A message type and a fields object are required',
    );
  }
  return { ...fields, v: PROTOCOL_VERSION, type };
}

export function createSnapshot(revision, state) {
  return createMessage(MESSAGE_TYPES.SNAPSHOT, { revision, state });
}

export function createInput(action, payload, sequence, at = Date.now()) {
  return createMessage(MESSAGE_TYPES.INPUT, { action, payload, sequence, at });
}

export function createError(code, message) {
  return createMessage(MESSAGE_TYPES.ERROR, { code, message });
}

/**
 * Validate a complete message, including fields specific to its type.
 * Returns a boolean so browser code can use it directly as a type guard.
 */
export function validateMessage(message) {
  if (
    !isRecord(message) ||
    message.v !== PROTOCOL_VERSION ||
    !isNonEmptyString(message.type) ||
    !KNOWN_TYPES.has(message.type)
  ) {
    return false;
  }

  switch (message.type) {
    case MESSAGE_TYPES.WELCOME:
      return (
        (message.role === 'host' || message.role === 'guest') &&
        isNonEmptyString(message.clientId) &&
        isValidRoomCode(message.code) &&
        typeof message.reconnecting === 'boolean'
      );
    case MESSAGE_TYPES.GUEST_STATUS:
      return (
        (message.status === 'joined' || message.status === 'left') &&
        isNonEmptyString(message.clientId) &&
        typeof message.reconnecting === 'boolean'
      );
    case MESSAGE_TYPES.HOST_STATUS:
      return message.status === 'joined' || message.status === 'left';
    case MESSAGE_TYPES.SNAPSHOT:
      return isSequence(message.revision) && hasOwn(message, 'state');
    case MESSAGE_TYPES.INPUT:
      return (
        isNonEmptyString(message.action) &&
        hasOwn(message, 'payload') &&
        isSequence(message.sequence) &&
        typeof message.at === 'number' &&
        Number.isFinite(message.at)
      );
    case MESSAGE_TYPES.ERROR:
      return isNonEmptyString(message.code) && isNonEmptyString(message.message);
    case MESSAGE_TYPES.ROOM_CLOSED:
      return isNonEmptyString(message.reason);
    case MESSAGE_TYPES.CLOSE_ROOM:
      return true;
    default:
      return false;
  }
}

/**
 * Parse JSON and validate only the common envelope. Call validateMessage for
 * type-specific validation. ProtocolError.code distinguishes bad JSON from a
 * bad envelope.
 */
export function parseMessage(text) {
  if (typeof text !== 'string') {
    throw new ProtocolError(ERROR_CODES.INVALID_MESSAGE, 'Message must be JSON text');
  }

  let message;
  try {
    message = JSON.parse(text);
  } catch {
    throw new ProtocolError(ERROR_CODES.INVALID_JSON, 'Message is not valid JSON');
  }

  if (
    !isRecord(message) ||
    message.v !== PROTOCOL_VERSION ||
    !isNonEmptyString(message.type)
  ) {
    throw new ProtocolError(
      ERROR_CODES.INVALID_MESSAGE,
      'Message must be an object with v: 1 and a string type',
    );
  }
  return message;
}

export function stringifyMessage(message) {
  if (!validateMessage(message)) {
    throw new ProtocolError(ERROR_CODES.INVALID_MESSAGE, 'Invalid protocol message');
  }
  return JSON.stringify(message);
}
