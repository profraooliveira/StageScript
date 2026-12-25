/**
 * Tempo real com um hub do ASP.NET Core, pela biblioteca oficial `@microsoft/signalr`.
 * A reconexão é só a da biblioteca, com a nossa política de espera.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { HubConnectionBuilder, LogLevel } from "@microsoft/signalr";
import {
  __RealtimeClient,
  Json,
  type JsonBody,
  type JsonClass,
  type PendingCall,
  type RealtimeOptions,
  type RequestOptions,
} from "stagescript";

/** O que o cliente usa de um `HubConnection`; o mesmo formato serve para uma conexão pronta. */
export interface HubConnectionLike {
  readonly state?: string;
  start(): Promise<void>;
  stop(): Promise<void>;
  send(name: string, ...args: any[]): Promise<void>;
  invoke(name: string, ...args: any[]): Promise<any>;
  on(name: string, handler: (...args: any[]) => void): void;
  off(name: string, handler: (...args: any[]) => void): void;
  onreconnecting(callback: (error?: Error) => void): void;
  onreconnected(callback: () => void): void;
  onclose(callback: (error?: Error) => void): void;
}

export interface SignalROptions extends RealtimeOptions {
  /** token de acesso; chamada a cada conexão, pode ser assíncrona */
  accessToken?: () => string | Promise<string>;
  /** conexão pronta (testes, configurações avançadas); `url` e `accessToken` são ignorados */
  connection?: HubConnectionLike;
}

export class SignalRClient extends __RealtimeClient {
  private _url: string;
  private _settings: SignalROptions;
  private _connection: HubConnectionLike | null = null;
  /** conexões em que os retornos de estado já foram registrados */
  private _wired = new WeakSet<HubConnectionLike>();
  /** nome do `on` → função registrada na conexão */
  private _hub = new Map<string, (...args: any[]) => void>();
  private _lastDelay = 0;

  constructor(url: string, options: SignalROptions = {}) {
    super(options);
    this._url = url;
    this._settings = options;
  }

  private _build(): HubConnectionLike {
    const { accessToken, reconnect, connection } = this._settings;
    if (connection) return connection;
    const builder = new HubConnectionBuilder()
      .withUrl(this._url, accessToken ? { accessTokenFactory: accessToken } : {})
      .configureLogging(LogLevel.Warning);
    if (reconnect !== false) {
      builder.withAutomaticReconnect({
        nextRetryDelayInMilliseconds: (context) => {
          const delay = this._delay(context.previousRetryCount);
          if (delay !== null) {
            this._lastDelay = delay;
            // a primeira espera é anunciada em `onreconnecting`; as seguintes, aqui
            if (this.state === "reconnecting") this._transportReconnecting(context.retryReason, context.previousRetryCount + 1, delay);
          }
          return delay;
        },
      });
    }
    return builder.build();
  }

  protected async _open(): Promise<void> {
    const connection = (this._connection = this._build());
    const current = (): boolean => connection === this._connection;
    if (!this._wired.has(connection)) {
      this._wired.add(connection);
      connection.onreconnecting((error) => current() && this._transportReconnecting(error, 1, this._lastDelay));
      connection.onreconnected(() => current() && this._transportReconnected());
      connection.onclose((error) => current() && this._transportClosed(error));
    }
    for (const [name, handler] of this._hub) {
      connection.off(name, handler);
      connection.on(name, handler);
    }
    await connection.start();
  }

  protected _shut(): Promise<void> {
    const connection = this._connection;
    this._connection = null;
    return connection ? connection.stop() : Promise.resolve();
  }

  protected override _ready(): boolean {
    const state = this._connection?.state;
    return state === undefined || state === "Connected";
  }

  protected override _listened(name: string): void {
    const handler = (...args: any[]): void => this._receive(name, args[0], ...args.slice(1));
    this._hub.set(name, handler);
    this._connection?.on(name, handler);
  }

  protected override _unlistened(name: string): void {
    const handler = this._hub.get(name);
    if (!handler) return;
    this._hub.delete(name);
    this._connection?.off(name, handler);
  }

  protected _transmit(name: string, value: unknown): void {
    this._connection!.send(name, ...(value === undefined ? [] : [value])).catch((error) => this._report(error));
  }

  protected _call(name: string, value: unknown): PendingCall {
    return this._invoke(name, value === undefined ? [] : [value]);
  }

  private _invoke(name: string, args: unknown[]): PendingCall {
    return { result: this._connection!.invoke(name, ...args), cancel: () => {} };
  }

  /** Método de hub com vários argumentos: `invoke("Enviar", [usuario, texto], Recibo)`. */
  invoke<T>(name: string, args: JsonBody, type: JsonClass<T>, options?: RequestOptions): Promise<T>;
  invoke(name: string, args?: JsonBody): Promise<any>;
  invoke(name: string, args: any = [], type?: JsonClass<any>, options?: RequestOptions): Promise<any> {
    return this._request(
      name,
      () => (args as unknown[]).map((value) => Json.toObject(value)),
      type,
      options,
      (data) => this._invoke(name, data),
    );
  }
}
