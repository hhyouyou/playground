import {
  ERROR_CODES,
  MESSAGE_TYPES,
  WS_PATH,
  ProtocolError,
  createError,
  createInput,
  createMessage,
  createSnapshot,
  isValidRoomCode,
  parseMessage,
  stringifyMessage,
  validateMessage,
} from './network-protocol.js';

const RECONNECT_DELAYS_MS = Object.freeze([1_000, 2_000, 5_000]);
const TERMINAL_ERROR_CODES = new Set([
  ERROR_CODES.ROOM_NOT_FOUND,
  ERROR_CODES.INVALID_TOKEN,
  ERROR_CODES.ROOM_FULL,
  ERROR_CODES.GUEST_NOT_JOINED,
  ERROR_CODES.INVALID_ROLE,
]);

function searchParamsFor(location) {
  if (!location) return new URLSearchParams();
  if (typeof location === 'string') {
    if (location.startsWith('?')) return new URLSearchParams(location);
    try {
      return new URL(location).searchParams;
    } catch {
      return new URLSearchParams();
    }
  }
  if (typeof location.search === 'string') {
    return new URLSearchParams(location.search);
  }
  if (typeof location.href === 'string') {
    try {
      return new URL(location.href).searchParams;
    } catch {
      // Fall through to an empty query for malformed location-like objects.
    }
  }
  return new URLSearchParams();
}

/** Return the first valid room code in the room or join query parameter. */
export function getRequestedRoomCode(location = globalThis.location) {
  const params = searchParamsFor(location);
  for (const key of ['room', 'join']) {
    const value = params.get(key);
    if (value === null) continue;
    const code = value.trim().toUpperCase();
    if (isValidRoomCode(code)) return code;
  }
  return null;
}

/** A valid room/join code marks the page as a guest; all other pages are neutral. */
export function getRequestedNetworkRole(location = globalThis.location) {
  return getRequestedRoomCode(location) === null ? null : 'guest';
}

class LanTransportError extends Error {
  constructor(code, message, { status = 0, body = null, cause = null } = {}) {
    super(message);
    this.name = 'LanTransportError';
    this.code = code;
    this.status = status;
    this.body = body;
    if (cause) this.cause = cause;
  }
}

function globalValue(name) {
  try {
    return globalThis[name] ?? null;
  } catch {
    return null;
  }
}

function pageHref(location) {
  if (typeof location === 'string') return location;
  if (typeof location?.href === 'string') return location.href;
  if (typeof location?.origin === 'string') {
    return `${location.origin}${location.pathname ?? '/'}${location.search ?? ''}`;
  }
  throw new LanTransportError(
    ERROR_CODES.INVALID_MESSAGE,
    'A page location with an http(s) href is required',
  );
}

function textFromMessageData(data) {
  if (typeof data === 'string') return Promise.resolve(data);
  if (data instanceof ArrayBuffer) {
    return Promise.resolve(new TextDecoder().decode(data));
  }
  if (ArrayBuffer.isView(data)) {
    return Promise.resolve(new TextDecoder().decode(data));
  }
  if (data && typeof data.text === 'function') {
    return Promise.resolve(data.text());
  }
  return Promise.reject(new ProtocolError(
    ERROR_CODES.INVALID_MESSAGE,
    'WebSocket message data must be JSON text',
  ));
}

/**
 * Browser transport for one LAN room participant.
 *
 * The optional third argument accepts fetch, WebSocket, storage, location,
 * setTimeout, and clearTimeout implementations for tests or non-window hosts.
 * `sequence` is the next input sequence number; the first input uses zero.
 */
export class LanSession {
  constructor(role, handlers = {}, {
    fetch: fetchImplementation,
    WebSocket: WebSocketImplementation,
    storage,
    location,
    setTimeout: setTimeoutImplementation,
    clearTimeout: clearTimeoutImplementation,
  } = {}) {
    if (role !== 'host' && role !== 'guest') {
      throw new RangeError('LanSession role must be host or guest');
    }

    this.role = role;
    this.code = null;
    this.roomInfo = null;
    this.connected = false;
    this.reconnecting = false;
    this.sequence = 0;

    this._handlers = handlers ?? {};
    this._fetch = fetchImplementation ?? globalValue('fetch');
    this._WebSocket = WebSocketImplementation ?? globalValue('WebSocket');
    this._storage = storage === undefined ? globalValue('sessionStorage') : storage;
    this._location = location ?? globalValue('location');
    this._setTimeout = setTimeoutImplementation ?? globalValue('setTimeout');
    this._clearTimeout = clearTimeoutImplementation ?? globalValue('clearTimeout');

    if (typeof this._fetch !== 'function') {
      throw new TypeError('A fetch implementation is required');
    }
    if (typeof this._WebSocket !== 'function') {
      throw new TypeError('A WebSocket implementation is required');
    }
    if (typeof this._setTimeout !== 'function' || typeof this._clearTimeout !== 'function') {
      throw new TypeError('setTimeout and clearTimeout implementations are required');
    }

    // Browser fetch may require its original receiver; Node and test doubles do not.
    const globalFetch = globalValue('fetch');
    if (this._fetch === globalFetch && globalFetch) this._fetch = globalFetch.bind(globalThis);
    this._setTimeout = this._setTimeout.bind(null);
    this._clearTimeout = this._clearTimeout.bind(null);

    this._socket = null;
    this._token = null;
    this._replacementRequested = false;
    this._reconnectTimer = null;
    this._reconnectAttempt = 0;
    this._manualClose = false;
    this._terminal = false;
  }

  async createRoom() {
    if (this.role !== 'host') {
      throw new ProtocolError(ERROR_CODES.NOT_ALLOWED, 'Only a host can create a room');
    }

    this._prepareForNewSession();
    const info = await this._post('/api/rooms');
    this._validateRoomInfo(info, 'hostToken');
    this.code = info.code;
    this.roomInfo = info;
    this._token = info.hostToken;
    this._saveToken();
    await this._connect();
    return this.roomInfo;
  }

  async resume(code) {
    if (this.role !== 'host') {
      throw new ProtocolError(ERROR_CODES.NOT_ALLOWED, 'Only a host can resume a room');
    }
    const normalizedCode = typeof code === 'string' ? code.trim().toUpperCase() : '';
    if (!isValidRoomCode(normalizedCode)) {
      throw new ProtocolError(ERROR_CODES.INVALID_MESSAGE, 'A valid six-character room code is required');
    }
    this._prepareForNewSession();
    this.code = normalizedCode;
    const savedToken = this._readToken();
    if (!savedToken) {
      throw new ProtocolError(ERROR_CODES.INVALID_TOKEN, 'No host credentials are stored for this room');
    }
    this._token = savedToken;
    this._replacementRequested = true;
    this.roomInfo = { code: normalizedCode, hostToken: savedToken, wsUrl: WS_PATH };
    await this._connect();
    return this.roomInfo;
  }

  async join(code) {
    if (this.role !== 'guest') {
      throw new ProtocolError(ERROR_CODES.NOT_ALLOWED, 'Only a guest can join a room');
    }

    const normalizedCode = typeof code === 'string' ? code.trim().toUpperCase() : '';
    if (!isValidRoomCode(normalizedCode)) {
      throw new ProtocolError(ERROR_CODES.INVALID_MESSAGE, 'A valid six-character room code is required');
    }

    this._prepareForNewSession();
    this.code = normalizedCode;
    this.sequence = Math.max(this.sequence, this._readSequence());
    const savedToken = this._readToken();
    if (savedToken) {
      this._token = savedToken;
      this._replacementRequested = true;
      this.roomInfo = { code: normalizedCode, guestToken: savedToken, wsUrl: WS_PATH };
    } else {
      const info = await this._post(`/api/rooms/${normalizedCode}/join`);
      this._validateRoomInfo(info, 'guestToken');
      this.code = info.code;
      this.roomInfo = info;
      this._token = info.guestToken;
      this._saveToken();
    }

    await this._connect();
    return this.roomInfo;
  }

  sendInput(action, payload = {}) {
    const message = createInput(action, payload, this.sequence);
    this._sendMessage(message);
    this.sequence += 1;
    this._saveSequence();
    return message;
  }

  sendSnapshot(revision, state) {
    if (this.role !== 'host') {
      throw new ProtocolError(ERROR_CODES.NOT_ALLOWED, 'Only a host can send snapshots');
    }
    const message = createSnapshot(revision, state);
    this._sendMessage(message);
    return message;
  }

  close(closeRoom = true) {
    this._manualClose = true;
    this._terminal = false;
    this._clearReconnectTimer();
    this.reconnecting = false;
    this._reconnectAttempt = 0;

    const socket = this._socket;
    if (socket && this.role === 'host' && closeRoom && this._isOpen(socket)) {
      try {
        socket.send(stringifyMessage(createMessage(MESSAGE_TYPES.CLOSE_ROOM)));
      } catch {
        // The close below still releases the local connection if the send races it.
      }
    }

    this.connected = false;
    if (!socket) return;
    try {
      socket.close(1000, 'client-close');
    } catch {
      // Some implementations throw while CONNECTING; their close event owns cleanup.
    }
  }

  _prepareForNewSession() {
    this._manualClose = true;
    this._clearReconnectTimer();
    const previousSocket = this._socket;
    this._socket = null;
    this.connected = false;
    if (previousSocket) {
      try {
        previousSocket.close(1000, 'session-replaced');
      } catch {
        // An obsolete socket is deliberately detached from this session.
      }
    }

    this._manualClose = false;
    this._terminal = false;
    this._replacementRequested = false;
    this.reconnecting = false;
    this._reconnectAttempt = 0;
    this.code = null;
    this.roomInfo = null;
    this._token = null;
  }

  _storageKey() {
    return `gold-miner:lan:${this.code}:${this.role}`;
  }

  _readToken() {
    try {
      const token = this._storage?.getItem(this._storageKey());
      return typeof token === 'string' && token.length > 0 ? token : null;
    } catch {
      return null;
    }
  }

  _saveToken() {
    try {
      this._storage?.setItem(this._storageKey(), this._token);
    } catch {
      // Storage can be unavailable in private contexts; in-memory reconnect still works.
    }
  }

  _sequenceStorageKey() {
    return `gold-miner:lan:sequence:${this.code}`;
  }

  _readSequence() {
    try {
      const value = Number(this._storage?.getItem(this._sequenceStorageKey()));
      return Number.isSafeInteger(value) && value >= 0 ? value : 0;
    } catch {
      return 0;
    }
  }

  _saveSequence() {
    try {
      this._storage?.setItem(this._sequenceStorageKey(), String(this.sequence));
    } catch {
      // In-memory sequencing still works when storage is unavailable.
    }
  }

  async _post(pathname) {
    let url;
    try {
      const base = new URL(pageHref(this._location));
      if (base.protocol !== 'http:' && base.protocol !== 'https:') {
        throw new Error('The page must use HTTP or HTTPS');
      }
      url = new URL(pathname, base);
    } catch (error) {
      const failure = new LanTransportError(
        ERROR_CODES.INVALID_MESSAGE,
        'A valid http(s) page location is required',
        { cause: error },
      );
      this._emitError(failure);
      throw failure;
    }

    let response;
    try {
      response = await this._fetch(url, { method: 'POST' });
    } catch (error) {
      const failure = new LanTransportError('network-error', 'Room API request failed', {
        cause: error,
      });
      this._emitError(failure);
      throw failure;
    }

    let body = null;
    try {
      body = await response.json();
    } catch {
      // The status/error fallback below is more useful than a JSON parse error.
    }

    if (!response.ok) {
      const apiError = body?.error;
      const failure = new LanTransportError(
        apiError?.code ?? 'http-error',
        apiError?.message ?? `Room API returned HTTP ${response.status}`,
        { status: response.status, body },
      );
      this._emitError(failure);
      throw failure;
    }
    return body;
  }

  _validateRoomInfo(info, tokenKey) {
    const valid = info && isValidRoomCode(info.code) &&
      typeof info[tokenKey] === 'string' && info[tokenKey].length > 0 &&
      typeof info.wsUrl === 'string' && info.wsUrl.length > 0;
    if (valid) return;
    const failure = new LanTransportError(
      ERROR_CODES.INVALID_MESSAGE,
      'Room API returned invalid session information',
      { body: info },
    );
    this._emitError(failure);
    throw failure;
  }

  _webSocketUrl() {
    const base = new URL(pageHref(this._location));
    if (base.protocol !== 'http:' && base.protocol !== 'https:') {
      throw new LanTransportError(
        ERROR_CODES.INVALID_MESSAGE,
        'A valid http(s) page location is required',
      );
    }
    const url = new URL(this.roomInfo?.wsUrl || WS_PATH, base);
    url.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('room', this.code);
    url.searchParams.set('role', this.role);
    url.searchParams.set('token', this._token);
    if (this._replacementRequested) url.searchParams.set('reconnect', '1');
    return url;
  }

  _connect() {
    if (this._manualClose || this._terminal || !this.code || !this._token) {
      return Promise.reject(new LanTransportError(
        ERROR_CODES.INVALID_MESSAGE,
        'The session has no room credentials or has been closed',
      ));
    }

    let url;
    try {
      url = this._webSocketUrl();
    } catch (error) {
      this._emitError(error);
      return Promise.reject(error);
    }

    let socket;
    try {
      socket = new this._WebSocket(url);
    } catch (error) {
      const failure = new LanTransportError('network-error', 'Unable to open WebSocket', {
        cause: error,
      });
      this._emitError(failure);
      return Promise.reject(failure);
    }
    this._socket = socket;

    return new Promise((resolve, reject) => {
      let opened = false;
      let settled = false;

      socket.onopen = () => {
        if (socket !== this._socket) return;
        opened = true;
        settled = true;
        const attempt = this._reconnectAttempt;
        const wasReconnecting = this.reconnecting || attempt > 0;
        this.connected = true;
        this.reconnecting = false;
        this._reconnectAttempt = 0;
        this._emit('onOpen', {
          code: this.code,
          role: this.role,
          reconnecting: wasReconnecting,
          attempt: wasReconnecting ? attempt : 0,
        });
        resolve({ code: this.code, role: this.role, reconnecting: wasReconnecting });
      };

      socket.onmessage = (event) => {
        if (socket !== this._socket) return;
        void textFromMessageData(event.data)
          .then((text) => this._receiveText(text))
          .catch((error) => this._emitError(error));
      };

      socket.onerror = (event) => {
        if (socket !== this._socket || this._manualClose) return;
        const message = event?.message || event?.error?.message || 'WebSocket connection error';
        this._emitError(new LanTransportError('network-error', message, {
          cause: event?.error,
        }));
      };

      socket.onclose = (event) => {
        if (socket !== this._socket) return;
        this._socket = null;
        this.connected = false;
        const info = {
          code: event?.code ?? 1006,
          reason: event?.reason ?? '',
          wasClean: event?.wasClean ?? false,
          manual: this._manualClose,
          roomCode: this.code,
          role: this.role,
        };
        this._emit('onDisconnect', info);

        if (!opened && !settled) {
          settled = true;
          reject(new LanTransportError('network-error', 'WebSocket closed before opening', {
            body: info,
          }));
        }
        if (!this._manualClose && !this._terminal) this._scheduleReconnect();
      };
    });
  }

  _receiveText(text) {
    let message;
    try {
      message = parseMessage(text);
      if (!validateMessage(message)) {
        throw new ProtocolError(ERROR_CODES.INVALID_MESSAGE, 'Invalid protocol message fields');
      }
    } catch (error) {
      this._emitError(error);
      return;
    }

    switch (message.type) {
      case MESSAGE_TYPES.WELCOME:
        this._emit('onWelcome', message);
        break;
      case MESSAGE_TYPES.GUEST_STATUS:
        this._emit('onGuestStatus', message);
        break;
      case MESSAGE_TYPES.HOST_STATUS:
        this._emit('onHostStatus', message);
        break;
      case MESSAGE_TYPES.SNAPSHOT:
        this._emit('onSnapshot', message);
        break;
      case MESSAGE_TYPES.INPUT:
        this._emit('onInput', message);
        break;
      case MESSAGE_TYPES.ERROR:
        if (TERMINAL_ERROR_CODES.has(message.code)) {
          this._terminal = true;
          this.reconnecting = false;
          this._clearReconnectTimer();
        }
        this._emit('onError', message);
        break;
      case MESSAGE_TYPES.ROOM_CLOSED:
        this._terminal = true;
        this.reconnecting = false;
        this._clearReconnectTimer();
        this._emit('onRoomClosed', message);
        break;
      case MESSAGE_TYPES.CLOSE_ROOM:
        this._emit('onCloseRoom', message);
        break;
      default:
        this._emitError(new ProtocolError(
          ERROR_CODES.INVALID_MESSAGE,
          'Unsupported protocol message',
        ));
    }
  }

  _scheduleReconnect() {
    if (this._manualClose || this._terminal || this._reconnectTimer !== null || !this.code) {
      return;
    }

    const attempt = this._reconnectAttempt + 1;
    const delay = RECONNECT_DELAYS_MS[
      Math.min(attempt - 1, RECONNECT_DELAYS_MS.length - 1)
    ];
    this._reconnectAttempt = attempt;
    this._replacementRequested = true;
    this.reconnecting = true;
    this._emit('onReconnecting', {
      attempt,
      delay,
      code: this.code,
      role: this.role,
    });

    this._reconnectTimer = this._setTimeout(() => {
      this._reconnectTimer = null;
      if (this._manualClose || this._terminal) return;
      this._connect().catch(() => {
        // A failed reconnect closes and schedules the next backoff interval.
      });
    }, delay);
  }

  _clearReconnectTimer() {
    if (this._reconnectTimer !== null) {
      this._clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }

  _isOpen(socket) {
    return socket?.readyState === (this._WebSocket.OPEN ?? 1);
  }

  _sendMessage(message) {
    const socket = this._socket;
    if (!this.connected || !this._isOpen(socket)) {
      throw new LanTransportError('not-connected', 'WebSocket is not connected');
    }
    const text = stringifyMessage(message);
    socket.send(text);
  }

  _emitError(error) {
    const message = error?.type === MESSAGE_TYPES.ERROR && validateMessage(error)
      ? error
      : createError(
        error?.code ?? ERROR_CODES.INVALID_MESSAGE,
        error?.message ?? 'Invalid network message',
      );
    if (TERMINAL_ERROR_CODES.has(message.code)) {
      this._terminal = true;
      this.reconnecting = false;
      this._clearReconnectTimer();
    }
    this._emit('onError', message);
  }

  _emit(name, value) {
    const handler = this._handlers?.[name];
    if (typeof handler === 'function') handler(value);
  }
}
