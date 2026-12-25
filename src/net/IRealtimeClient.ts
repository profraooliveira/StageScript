import { __interface } from "../compiler/helpers";
import type { IEventDispatcher as EventDispatcherContract } from "../events/IEventDispatcher";
import { IEventDispatcher, type RuntimeInterface } from "../utils/interfaces";
import type { JsonBody, JsonClass } from "./Json";

export interface RequestOptions {
  /** milissegundos; 0 = sem limite */
  timeout?: number;
}

/** API comum a `WebSocketClient` e `SignalRClient`. */
export interface IRealtimeClient extends EventDispatcherContract {
  readonly state: string;
  connect(): Promise<void>;
  close(): Promise<void>;
  on<T>(name: string, type: JsonClass<T>, handler: (value: T) => void): void;
  on(name: string, handler: (value: any) => void): void;
  off(name: string, handler?: Function): void;
  send(name: string, value?: JsonBody): void;
  request<T>(name: string, value: JsonBody, type: JsonClass<T>, options?: RequestOptions): Promise<T>;
  request(name: string, value?: JsonBody): Promise<any>;
}
export const IRealtimeClient: RuntimeInterface<IRealtimeClient> = __interface("IRealtimeClient", [IEventDispatcher as any]);
