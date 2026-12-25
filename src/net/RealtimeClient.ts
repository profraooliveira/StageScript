/**
 * Base interna dos clientes de tempo real: ouvintes, fila, estados, reconexão e decodificação.
 * As subclasses só abrem, transmitem e encerram.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { __implements } from "../compiler/helpers";
import { EventDispatcher } from "../events/EventDispatcher";
import { IRealtimeClient, type RequestOptions } from "./IRealtimeClient";
import { Json, type JsonBody, type JsonClass, type JsonOptions } from "./Json";
import { RealtimeError } from "./RealtimeError";
import { RealtimeEvent } from "./RealtimeEvent";
import { RealtimeState } from "./RealtimeState";

export interface ReconnectOptions {
  /** primeira espera, em ms (500) */
  initial?: number;
  /** maior espera (30000) */
  max?: number;
  factor?: number;
  /** fração aleatória descontada da espera (0.5) */
  jitter?: number;
  /** tentativas antes de desistir (10) */
  attempts?: number;
}

export interface RealtimeOptions extends JsonOptions {
  reconnect?: false | ReconnectOptions;
  /** tamanho da fila de envio (100); `false` desliga */
  queue?: false | number;
  /** tempo limite de `request`, em ms (30000) */
  timeout?: number;
}

export interface PendingCall {
  result: Promise<unknown>;
  cancel(): void;
}

interface Listener {
  type: JsonClass<unknown> | null;
  handler: Function;
}

interface Queued {
  run(): void;
  /** desistência: o cliente não vai mais enviar */
  drop(error: RealtimeError): void;
}

export abstract class RealtimeClient extends EventDispatcher {
  /** @internal */ protected _options: RealtimeOptions;
  private _state: string = RealtimeState.CLOSED;
  /** fechado de vez (`close` ou fim das tentativas): `send` lança até um novo `connect` */
  private _dead = false;
  /** muda a cada `connect`/`close`: invalida o que ainda está em andamento */
  private _epoch = 0;
  private _connecting: Promise<void> | null = null;
  private _waiters: { resolve(): void; reject(error: unknown): void }[] = [];
  private _queue: Queued[] = [];
  private _handlers = new Map<string, Listener[]>();
  private _requests = new Set<(error: RealtimeError) => void>();
  private _timer: ReturnType<typeof setTimeout> | null = null;
  private _attempt = 0;

  constructor(options: RealtimeOptions = {}) {
    super();
    this._options = options;
  }

  /* ---------- o que o transporte implementa ---------- */

  /** abre a conexão; rejeita se não conseguir */
  protected abstract _open(): Promise<void>;
  /** encerra a conexão e o que estiver abrindo */
  protected abstract _shut(): Promise<void>;
  protected abstract _transmit(name: string, value: unknown): void;
  protected abstract _call(name: string, value: unknown): PendingCall;
  /** a conexão aberta aceita mensagens agora? */
  protected _ready(): boolean {
    return true;
  }
  protected _listened(_name: string): void {}
  protected _unlistened(_name: string): void {}

  /* ---------- estado ---------- */

  get state(): string {
    return this._state;
  }

  connect(): Promise<void> {
    if (this._state === RealtimeState.OPEN) return Promise.resolve();
    if (this._state === RealtimeState.RECONNECTING) {
      return new Promise((resolve, reject) => this._waiters.push({ resolve, reject }));
    }
    if (this._connecting) return this._connecting;
    this._dead = false;
    this._attempt = 0;
    const epoch = ++this._epoch;
    this._state = RealtimeState.CONNECTING;
    const promise = new Promise<void>((resolve, reject) => {
      this._waiters.push({ resolve, reject });
      this._open().then(
        () => {
          if (epoch === this._epoch) this._opened(RealtimeEvent.OPEN);
        },
        (cause) => {
          if (epoch !== this._epoch) return;
          this._state = RealtimeState.CLOSED;
          this._connecting = null;
          const error = this._failure("não foi possível conectar", cause);
          // antes do ERROR: um connect() feito no ouvinte não pode herdar este erro
          this._settle(error);
          this._discard(error);
        },
      );
    });
    this._connecting = promise;
    return promise;
  }

  close(): Promise<void> {
    const wasClosed = this._state === RealtimeState.CLOSED;
    const error = new RealtimeError("cliente fechado", RealtimeError.CLOSED);
    this._finish(error);
    this._settle(error);
    if (!wasClosed) this._emit(new RealtimeEvent(RealtimeEvent.CLOSE));
    const names = [...this._handlers.keys()];
    this._handlers.clear();
    for (const name of names) this._unlistened(name);
    return this._shut();
  }

  /* ---------- mensagens ---------- */

  on<T>(name: string, type: JsonClass<T>, handler: (value: T) => void): void;
  on(name: string, handler: (value: any) => void): void;
  on(name: string, a: any, b?: Function): void {
    const listener: Listener = b ? { type: a, handler: b } : { type: null, handler: a };
    if (typeof listener.handler !== "function") throw new TypeError("O ouvinte deve ser uma função.");
    const list = this._handlers.get(name) ?? [];
    if (list.some((l) => l.handler === listener.handler)) return;
    this._handlers.set(name, [...list, listener]);
    if (!list.length) this._listened(name);
  }

  off(name: string, handler?: Function): void {
    const list = this._handlers.get(name);
    if (!list) return;
    const next = handler ? list.filter((l) => l.handler !== handler) : [];
    if (next.length) return void this._handlers.set(name, next);
    this._handlers.delete(name);
    this._unlistened(name);
  }

  send(name: string, value?: JsonBody): void {
    // codificado já: a fila guarda a mensagem como estava na chamada
    const data = value === undefined ? undefined : Json.toObject(value);
    this._dispatchOrQueue({ run: () => this._transmit(name, data), drop: () => {} });
  }

  request<T>(name: string, value: JsonBody, type: JsonClass<T>, options?: RequestOptions): Promise<T>;
  request(name: string, value?: JsonBody): Promise<any>;
  request(name: string, value?: any, type?: JsonClass<any>, options?: RequestOptions): Promise<any> {
    return this._request(name, value === undefined ? undefined : () => Json.toObject(value), type, options, (data) =>
      this._call(name, data),
    );
  }

  /** @internal Prazo, fila e decodificação de uma chamada com resposta. */
  protected _request(
    name: string,
    encode: (() => unknown) | undefined,
    type: JsonClass<any> | null | undefined,
    options: RequestOptions | undefined,
    call: (data: any) => PendingCall,
  ): Promise<any> {
    return new Promise((resolve, reject) => {
      const data = encode?.();
      const limit = options?.timeout ?? this._options.timeout ?? 30000;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let pending: PendingCall | null = null;
      let done = false;
      const settle = (run: () => void): void => {
        if (done) return;
        done = true;
        if (timer !== null) clearTimeout(timer);
        this._requests.delete(abort);
        const at = this._queue.indexOf(item);
        if (at >= 0) this._queue.splice(at, 1);
        run();
      };
      const abort = (error: unknown): void =>
        settle(() => {
          pending?.cancel();
          reject(error);
        });
      const item: Queued = {
        run: () => {
          pending = call(data);
          pending.result.then(
            (response) => settle(() => {
              try {
                resolve(type ? this._decode(response, type) : response);
              } catch (error) {
                reject(error);
              }
            }),
            (error) => settle(() => reject(error)),
          );
        },
        drop: abort,
      };
      this._dispatchOrQueue(item);
      if (done) return;
      this._requests.add(abort);
      if (limit > 0) {
        timer = setTimeout(
          () => abort(new RealtimeError(`request "${name}": sem resposta em ${limit} ms`, RealtimeError.TIMEOUT)),
          limit,
        );
      }
    });
  }

  private _dispatchOrQueue(item: Queued): void {
    if (this._state === RealtimeState.OPEN && this._ready()) return item.run();
    if (this._dead) throw new RealtimeError("cliente fechado: chame connect() antes de enviar", RealtimeError.CLOSED);
    const limit = this._options.queue ?? 100;
    if (limit === false) throw new RealtimeError("conexão não está aberta", RealtimeError.CLOSED);
    if (this._queue.length >= limit) throw new RealtimeError(`fila de envio cheia (${limit})`, RealtimeError.QUEUE_FULL);
    this._queue.push(item);
  }

  /* ---------- recebidas ---------- */

  private _decode(data: unknown, type: JsonClass<unknown>): unknown {
    // um texto que chega como carga não deve ser interpretado de novo
    return Json.decode(typeof data === "string" ? JSON.stringify(data) : data, type, this._options);
  }

  /** @internal Entrega uma mensagem aos ouvintes de `on`. */
  protected _receive(name: string, data: unknown, ...rest: unknown[]): void {
    for (const { type, handler } of this._handlers.get(name) ?? []) {
      try {
        const result = handler.call(undefined, type ? this._decode(data, type) : data, ...rest);
        if (typeof result?.then === "function") result.then(undefined, (error: unknown) => this._report(error));
      } catch (error) {
        this._report(error);
      }
    }
  }

  /** @internal */
  protected _report(error: unknown): void {
    if (this.hasEventListener(RealtimeEvent.ERROR)) this._emit(new RealtimeEvent(RealtimeEvent.ERROR, error));
    else console.error(error);
  }

  private _emit(event: RealtimeEvent): void {
    try {
      this.dispatchEvent(event);
    } catch (error) {
      // um ouvinte com erro não pode interromper a máquina de estados
      console.error(error);
    }
  }

  /* ---------- conexão ---------- */

  private _failure(message: string, cause: unknown): RealtimeError {
    const error = new RealtimeError(`${message}: ${(cause as Error)?.message ?? cause}`, RealtimeError.DROPPED);
    (error as { cause?: unknown }).cause = cause;
    return error;
  }

  private _settle(error?: unknown): void {
    for (const waiter of this._waiters.splice(0)) error ? waiter.reject(error) : waiter.resolve();
  }

  /** A conexão não vai acontecer: o que estava na fila não sai numa conexão posterior. */
  private _discard(error: RealtimeError): void {
    const unsent = this._queue.splice(0);
    for (const item of unsent) item.drop(error);
    if (unsent.length) this._report(new RealtimeError(`${unsent.length} mensagem(ns) da fila não foram enviadas`, RealtimeError.DROPPED));
  }

  private _opened(type: string): void {
    this._state = RealtimeState.OPEN;
    this._connecting = null;
    this._attempt = 0;
    const epoch = this._epoch;
    // antes da fila: o ouvinte pode se autenticar ou reentrar em salas primeiro
    this._emit(new RealtimeEvent(type));
    while (epoch === this._epoch && this._state === RealtimeState.OPEN && this._queue.length && this._ready()) {
      const item = this._queue.shift()!;
      try {
        item.run();
      } catch (error) {
        item.drop(error as RealtimeError);
        this._report(error);
      }
    }
    if (epoch === this._epoch) this._settle();
  }

  /** Para tudo: temporizadores, fila e chamadas pendentes. */
  private _finish(error: RealtimeError): void {
    this._epoch++;
    this._dead = true;
    this._state = RealtimeState.CLOSED;
    this._connecting = null;
    if (this._timer !== null) clearTimeout(this._timer);
    this._timer = null;
    const queued = this._queue.splice(0);
    for (const item of queued) item.drop(error);
    for (const abort of [...this._requests]) abort(error);
  }

  /**
   * @internal A conexão aberta caiu sem `close()` do autor. Com `reconnect: false` (ou
   * `retry` falso, quando o servidor encerrou de propósito), o cliente fica fechado.
   */
  protected _lost(cause?: unknown, retry = true): void {
    if (this._state !== RealtimeState.OPEN) return;
    if (!retry || this._options.reconnect === false) return this._giveUp(cause);
    this._state = RealtimeState.RECONNECTING;
    this._schedule(cause);
  }

  private _giveUp(cause: unknown): void {
    const unsent = this._queue.length;
    const error = this._failure("conexão encerrada", cause ?? "sem reconexão");
    this._finish(error);
    this._settle(error);
    if (unsent) this._report(new RealtimeError(`${unsent} mensagem(ns) da fila não foram enviadas`, RealtimeError.DROPPED));
    this._emit(new RealtimeEvent(RealtimeEvent.CLOSE, cause ?? null));
  }

  /** @internal Espera antes da tentativa `attempt` (a partir de 0), ou `null` para desistir. */
  protected _delay(attempt: number): number | null {
    const { initial = 500, max = 30000, factor = 2, jitter = 0.5, attempts = 10 } = this._options.reconnect || {};
    if (attempt >= attempts) return null;
    return Math.round(Math.min(max, initial * factor ** attempt) * (1 - jitter * Math.random()));
  }

  private _schedule(cause: unknown): void {
    const delay = this._delay(this._attempt);
    if (delay === null) return this._giveUp(cause);
    const attempt = ++this._attempt;
    const epoch = this._epoch;
    this._timer = setTimeout(() => {
      this._timer = null;
      this._open().then(
        () => {
          if (epoch === this._epoch) this._opened(RealtimeEvent.RECONNECTED);
        },
        (error) => {
          if (epoch === this._epoch) this._schedule(error);
        },
      );
    }, delay);
    this._emit(new RealtimeEvent(RealtimeEvent.RECONNECTING, cause ?? null, attempt, delay));
  }

  /* ---------- reconexão feita pelo transporte (SignalR) ---------- */

  /** @internal */
  protected _transportReconnecting(cause: unknown, attempt: number, delay: number): void {
    if (this._state !== RealtimeState.OPEN && this._state !== RealtimeState.RECONNECTING) return;
    this._state = RealtimeState.RECONNECTING;
    this._emit(new RealtimeEvent(RealtimeEvent.RECONNECTING, cause ?? null, attempt, delay));
  }

  /** @internal */
  protected _transportReconnected(): void {
    if (this._state === RealtimeState.RECONNECTING) this._opened(RealtimeEvent.RECONNECTED);
  }

  /** @internal O transporte encerrou e não vai tentar de novo. */
  protected _transportClosed(cause?: unknown): void {
    if (this._state === RealtimeState.OPEN || this._state === RealtimeState.RECONNECTING) this._giveUp(cause);
  }
}
__implements(RealtimeClient, [IRealtimeClient]);
