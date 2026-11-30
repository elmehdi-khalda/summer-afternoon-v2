import * as protobuf from 'protobufjs';
import { events } from './events';

const TYPEMAP: Record<string, string> = {
  number: 'double',
  string: 'string',
  boolean: 'bool',
};

export function inferJSON(
  messageName = 'JsonData',
  data: Record<string, unknown> = {},
  dataTypesOverwrite: Record<string, string> = {}
): string {
  const fields: string[] = [];
  Object.keys(data).forEach((key, idx) => {
    const val = data[key];
    const typeOfVal = typeof val;
    const isArray = Array.isArray(val) && val.length > 0;
    let protoType = isArray ? TYPEMAP[typeof val[0]] : TYPEMAP[typeOfVal];
    if (key in dataTypesOverwrite) {
      protoType = dataTypesOverwrite[key];
    }
    if (typeOfVal === 'number' || typeOfVal === 'string' || typeOfVal === 'boolean') {
      fields.push(`    ${protoType} ${key} = ${idx + 1};`);
      return;
    }
    if (isArray) {
      fields.push(`    repeated ${protoType} ${key} = ${idx + 1};`);
    }
  });

  return `syntax = "proto3";\n\nmessage ${messageName} {\n${fields.join('\n')}\n}`;
}

export function createMessage(
  messageName: string,
  data: Record<string, unknown>,
  dataTypesOverwrite: Record<string, string>
): protobuf.Type {
  const schema = inferJSON(messageName, data, dataTypesOverwrite);
  const root = new protobuf.Root();
  protobuf.parse(schema, root);
  return root.lookupType(messageName);
}

const decoder = new TextDecoder();
const noop = () => {};

export interface MicroRealmConnectionOptions {
  servers?: string | string[];
  roomPrefix?: string;
  roomRequested?: string;
  data?: Record<string, unknown>;
  dataTypesOverwrite?: Record<string, string>;
  updateRate?: number;
  pingRate?: number;
  inactiveDisconnect?: boolean;
  inactiveDisconnectTime?: number;
  addClient?: (id: string, data: Record<string, unknown>) => void;
  removeClient?: (id: string) => void;
  removeAllClients?: () => void;
  onRoomJoined?: (room: string) => void;
  onConnect?: () => void;
  onDisconnect?: () => void;
}

export class MicroRealmConnection {
  _servers: string[];
  _serverFirstConnection = true;
  _serverIndex = 0;
  _serverTime = 0;
  _roomPrefix: string;
  _roomRequested: string;
  _roomLast = '';
  _updateRate: number;
  _pingRate: number;
  _inactiveDisconnect: boolean;
  _inactiveDisconnectTime: number;
  _data: Record<string, unknown>;
  _dataUpdateTime = 0;
  _prevData: string;
  _protoMsg: protobuf.Type;
  _protoMsgFields: number;
  _clients = new Map<string, Record<string, unknown>>();
  _localID: string | null = null;
  _removeAllClients: () => void;
  _addClient: (id: string, data: Record<string, unknown>) => void;
  _removeClient: (id: string) => void;
  _onRoomJoined: (room: string) => void;
  _onConnect: () => void;
  _onDisconnect: () => void;
  _connected = false;
  _socket!: WebSocket;
  _boundInactiveReconnect: () => void;
  _boundOpen: () => void;
  _boundMessage: (e: MessageEvent) => void;
  _boundClose: (e?: unknown) => void;
  _boundPing: () => void;
  _boundRelay: () => void;
  _inactiveReconnectInterval: ReturnType<typeof setInterval> | null = null;
  _pingInterval: ReturnType<typeof setInterval> | null = null;
  _relayInterval: ReturnType<typeof setInterval> | null = null;
  _retryTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor({
    servers = ['ws://localhost:3005'],
    roomPrefix = 'default',
    roomRequested = '',
    data = {},
    dataTypesOverwrite = {},
    updateRate = 35,
    pingRate = 30,
    inactiveDisconnect = false,
    inactiveDisconnectTime = 300,
    addClient = noop,
    removeClient = noop,
    removeAllClients = noop,
    onRoomJoined = noop,
    onConnect = noop,
    onDisconnect = noop,
  }: MicroRealmConnectionOptions = {}) {
    this._servers = typeof servers === 'string' ? [servers] : servers;
    this._roomPrefix = roomPrefix;
    this._roomRequested = roomRequested;
    this._updateRate = updateRate;
    this._pingRate = pingRate;
    this._inactiveDisconnect = inactiveDisconnect;
    this._inactiveDisconnectTime = inactiveDisconnectTime * 1000;
    this._data = data;
    this._prevData = JSON.stringify(this._data);
    this._protoMsg = createMessage('RealmData', this._data, dataTypesOverwrite);
    this._protoMsgFields = Object.keys(this._protoMsg.fields).length;

    this._removeAllClients = removeAllClients;
    this._addClient = addClient;
    this._removeClient = removeClient;
    this._onRoomJoined = onRoomJoined;
    this._onConnect = onConnect;
    this._onDisconnect = onDisconnect;

    this._boundInactiveReconnect = this._inactiveReconnect.bind(this);
    this._boundOpen = this._open.bind(this);
    this._boundMessage = this._message.bind(this);
    this._boundClose = this._close.bind(this);
    this._boundPing = this._ping.bind(this);
    this._boundRelay = this._relay.bind(this);

    this._createSocket();
    events.on('visibility_change', this._forceConnectionState, this);
  }

  _createSocket(): void {
    this._socket = new WebSocket(this._servers[this._serverIndex], 'permessage-deflate');
    this._socket.binaryType = 'arraybuffer';
    this._socket.onopen = this._boundOpen;
    this._socket.onmessage = this._boundMessage;
    this._socket.onerror = this._boundClose;
    this._socket.onclose = this._boundClose;
  }

  _forceConnectionState(visible: boolean): void {
    this._close(false);
    if (visible) {
      this._createSocket();
    }
  }

  _open(): void {
    this._serverFirstConnection = false;
    this._connected = true;
    this._onConnect();
  }

  _close(retry?: unknown): void {
    this._socket.onopen = null;
    this._socket.onmessage = null;
    this._socket.onclose = null;
    this._socket.onerror = null;

    if (this._inactiveReconnectInterval) clearInterval(this._inactiveReconnectInterval);
    if (this._pingInterval) clearInterval(this._pingInterval);
    if (this._relayInterval) clearInterval(this._relayInterval);
    if (this._retryTimeout) clearTimeout(this._retryTimeout);

    this._socket.close();
    if (this._connected) {
      this._connected = false;
      this._onDisconnect();
    }

    if (retry !== false) {
      if (this._serverFirstConnection) {
        this._serverIndex = (this._serverIndex + 1) % this._servers.length;
      }
      this._retryTimeout = setTimeout(() => {
        this._createSocket();
      }, 1000);
    }
  }

  _message(event: MessageEvent): void {
    try {
      if (typeof event.data !== 'string') {
        const buffer = event.data as ArrayBuffer;
        const clientId = decoder.decode(buffer.slice(0, 2));
        const decoded = this._protoMsg.decode(new Uint8Array(buffer.slice(2))) as unknown as Record<
          string,
          unknown
        >;
        const keys = Object.keys(decoded);
        const existing = this._clients.get(clientId);
        if (existing) {
          keys.forEach((key) => {
            if (!(decoded[key] instanceof Array && (decoded[key] as unknown[]).length === 0)) {
              existing[key] = decoded[key];
            }
          });
        } else {
          this._relay(true);
          const count = keys.reduce(
            (acc, key) =>
              decoded[key] instanceof Array && (decoded[key] as unknown[]).length === 0
                ? acc
                : acc + 1,
            0
          );
          if (count !== this._protoMsgFields) return;
          this._clients.set(clientId, decoded);
          this._addClient(clientId, decoded);
        }
        return;
      }

      if (event.data === 'pong') return;
      const msg = JSON.parse(event.data) as { id?: string; t?: number; r?: string; leave?: string };

      if (msg.id && typeof msg.id === 'string') {
        this._localID = msg.id;
        this._serverTime = msg.t || Date.now();
        this._requestRoom();
      } else if (msg.r && typeof msg.r === 'string') {
        this._removeAllClients();
        this._clients.clear();
        this._roomLast = msg.r;
        if (this._pingInterval) clearInterval(this._pingInterval);
        this._pingInterval = setInterval(this._boundPing, this._pingRate * 1000);
        if (this._relayInterval) clearInterval(this._relayInterval);
        this._relayInterval = setInterval(this._boundRelay, this._updateRate);
        this._dataUpdateTime = Date.now();
        this._relay(true);
        this._onRoomJoined(this._roomLast);
      } else if (msg.leave && typeof msg.leave === 'string') {
        if (!this._clients.has(msg.leave)) return;
        this._clients.delete(msg.leave);
        this._removeClient(msg.leave);
      }
    } catch (err) {
      console.log('websocket error', err);
    }
  }

  _ping(): void {
    this._socket.send('ping');
  }

  _requestRoom(room = ''): void {
    if (room !== '') {
      this._roomRequested = room;
    }
    this._socket.send(JSON.stringify({ r: [this._roomPrefix, this._roomRequested, this._roomLast] }));
  }

  _retrieveChangedData(): Record<string, unknown> {
    const prev = JSON.parse(this._prevData) as Record<string, unknown>;
    const diff: Record<string, unknown> = {};
    Object.keys(this._data).forEach((key) => {
      if (JSON.stringify(prev[key]) !== JSON.stringify(this._data[key])) {
        diff[key] = this._data[key];
      }
    });
    return diff;
  }

  _relay(force = false): void {
    if (force) {
      this._prevData = JSON.stringify(this._data);
      this._sendRelayedData(JSON.parse(this._prevData) as Record<string, unknown>);
    } else {
      const diff = this._retrieveChangedData();
      if (Object.keys(diff).length > 0) {
        this._dataUpdateTime = Date.now();
        this._prevData = JSON.stringify(this._data);
        this._sendRelayedData(diff);
      } else if (
        this._inactiveDisconnect &&
        Date.now() - this._dataUpdateTime > this._inactiveDisconnectTime
      ) {
        this._forceConnectionState(false);
        this._inactiveReconnectInterval = setInterval(this._boundInactiveReconnect, 1000);
      }
    }
  }

  _inactiveReconnect(): void {
    if (Object.keys(this._retrieveChangedData()).length > 0) {
      this._forceConnectionState(true);
    }
  }

  _sendRelayedData(data: Record<string, unknown>): void {
    const err = this._protoMsg.verify(data);
    if (err) {
      console.warn('websocket data error', err);
      return;
    }
    const msg = this._protoMsg.create(data);
    const bytes = this._protoMsg.encode(msg).finish();
    this._socket.send(bytes as unknown as ArrayBufferView<ArrayBuffer>);
  }

  _dispose(): void {
    events.off('visibility_change', this._forceConnectionState, this);
    this._close(false);
  }
}
