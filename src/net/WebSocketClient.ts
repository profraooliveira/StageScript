/** Tempo real sobre WebSocket puro, com envelope `{ type, data, id }`. */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { RealtimeClient, type PendingCall, type RealtimeOptions } from "./RealtimeClient";
import { RealtimeError } from "./RealtimeError";

export interface Envelope {
  type?: string;
  data?: any;
  id?: string;
  /** presente numa resposta: a promessa de `request` rejeita */
  error?: any;
}

export interface WebSocketCodec {
  encode(message: Envelope): string | ArrayBuffer;
  decode(raw: any): Envelope;
}

export interface WebSocketOptions extends RealtimeOptions {
  protocols?: string | string[];
  /** nomes das chaves do envelope (codificador padrão) */
  envelope?: { type?: string; data?: string; id?: string; error?: string };
  codec?: WebSocketCodec;
  /** `message`: texto enviado como está, ou envelope (padrão `{ type: "ping" }`) */
  heartbeat?: { interval: number; timeout?: number; message?: any };
  /** testes e ambientes sem `WebSocket` */
  socket?: (url: string, protocols?: string | string[]) => WebSocket;
}

function jsonCodec(keys: WebSocketOptions["envelope"] = {}): WebSocketCodec {
  const { type = "type", data = "data", id = "id", error = "error" } = keys;
  return {
    encode(message) {
      const out: Record<string, unknown> = { [type]: message.type };
      if (message.data !== undefined) out[data] = message.data;
      if (message.id !== undefined) out[id] = message.id;
      if (message.error !== undefined) out[error] = message.error;
      return JSON.stringify(out);
    },
    decode(raw) {
      const value = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
      if (typeof value !== "object" || value === null) throw new RealtimeError("mensagem sem envelope", RealtimeError.REMOTE, value);
      return { type: value[type], data: value[data], id: value[id], error: value[error] };
    },
  };
}

export class WebSocketClient extends RealtimeClient {
  private _url: string | (() => string | Promise<string>);
  private _settings: WebSocketOptions;
  private _codec: WebSocketCodec;
  private _socket: WebSocket | null = null;
  private _abortOpen: ((error: Error) => void) | null = null;
  private _token = 0;
  private _pending = new Map<string, { resolve(data: unknown): void; reject(error: Error): void }>();
  private _prefix = Math.random().toString(36).slice(2, 8);
  private _next = 0;
  private _interval: ReturnType<typeof setInterval> | null = null;
  private _deadline: ReturnType<typeof setTimeout> | null = null;

  constructor(url: string | (() => string | Promise<string>), options: WebSocketOptions = {}) {
    super(options);
    this._url = url;
    this._settings = options;
    this._codec = options.codec ?? jsonCodec(options.envelope);
  }

  protected async _open(): Promise<void> {
    this._detach();
    const token = this._token;
    const url = typeof this._url === "function" ? await this._url() : this._url;
    if (token !== this._token) throw new RealtimeError("conexão cancelada", RealtimeError.CLOSED);
    const { protocols, socket: create } = this._settings;
    const socket = create ? create(url, protocols) : new WebSocket(url, protocols);
    this._socket = socket;
    socket.binaryType = "arraybuffer";
    return new Promise((resolve, reject) => {
      this._abortOpen = reject;
      const failed = (event: any): void => {
        // a falha tem causa própria: o `_detach` não pode rejeitar antes com "conexão cancelada"
        this._abortOpen = null;
        this._detach();
        reject(new RealtimeError(event?.message || `conexão recusada${event?.code ? ` (${event.code})` : ""}`, RealtimeError.DROPPED));
      };
      socket.onerror = failed;
      socket.onclose = failed;
      socket.onopen = () => {
        this._abortOpen = null;
        // o `error` é sempre seguido de `close`
        socket.onerror = () => {};
        socket.onclose = (event) => this._dropped(`código ${event?.code ?? "?"}`);
        this._startHeartbeat();
        resolve();
      };
      socket.onmessage = (event) => this._message(event.data);
    });
  }

  /** Solta o socket atual, os temporizadores e as chamadas que já tinham sido enviadas. */
  private _detach(): void {
    this._token++;
    if (this._interval !== null) clearInterval(this._interval);
    if (this._deadline !== null) clearTimeout(this._deadline);
    this._interval = this._deadline = null;
    const socket = this._socket;
    this._socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = null;
      // o `ws` do Node lança se o `error` de um socket fechado durante a abertura não for ouvido
      socket.onerror = () => {};
      try {
        socket.close(1000);
      } catch {
        // já estava fechado
      }
    }
    const abort = this._abortOpen;
    this._abortOpen = null;
    abort?.(new RealtimeError("conexão cancelada", RealtimeError.CLOSED));
    const pending = [...this._pending.values()];
    this._pending.clear();
    const error = new RealtimeError("a conexão caiu antes da resposta", RealtimeError.DROPPED);
    for (const call of pending) call.reject(error);
  }

  private _dropped(reason: string): void {
    this._detach();
    this._lost(new RealtimeError(`conexão encerrada: ${reason}`, RealtimeError.DROPPED));
  }

  protected _shut(): Promise<void> {
    this._detach();
    return Promise.resolve();
  }

  protected override _ready(): boolean {
    return this._socket?.readyState === 1;
  }

  protected _transmit(name: string, value: unknown): void {
    this._socket!.send(this._codec.encode({ type: name, data: value }));
  }

  protected _call(name: string, value: unknown): PendingCall {
    const id = `${this._prefix}-${++this._next}`;
    const result = new Promise<unknown>((resolve, reject) => this._pending.set(id, { resolve, reject }));
    try {
      this._socket!.send(this._codec.encode({ type: name, data: value, id }));
    } catch (error) {
      this._pending.get(id)?.reject(error as Error);
      this._pending.delete(id);
    }
    return { result, cancel: () => void this._pending.delete(id) };
  }

  private _message(raw: unknown): void {
    // qualquer mensagem é sinal de vida
    if (this._deadline !== null) {
      clearTimeout(this._deadline);
      this._deadline = null;
    }
    let message: Envelope;
    try {
      message = this._codec.decode(raw);
    } catch (error) {
      return this._report(error);
    }
    const call = message.id !== undefined && message.id !== null ? this._pending.get(message.id) : undefined;
    if (call) {
      this._pending.delete(message.id!);
      if (message.error !== undefined && message.error !== null) {
        const detail = typeof message.error === "string" ? message.error : (message.error.message ?? "erro do servidor");
        call.reject(new RealtimeError(detail, RealtimeError.REMOTE, message.error));
      } else call.resolve(message.data);
    } else if (typeof message.type === "string") {
      this._receive(message.type, message.data);
    }
  }

  private _startHeartbeat(): void {
    const heartbeat = this._settings.heartbeat;
    if (!heartbeat) return;
    const { interval, timeout = interval, message = { type: "ping" } } = heartbeat;
    this._interval = setInterval(() => {
      if (this._deadline !== null || !this._ready()) return;
      this._socket!.send(typeof message === "string" ? message : this._codec.encode(message));
      // em rede morta o `close` pode demorar: o socket é solto na hora
      this._deadline = setTimeout(() => this._dropped("sem resposta ao heartbeat"), timeout);
    }, interval);
  }
}
