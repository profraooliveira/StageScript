/** Valor de runtime das interfaces do runtime, para `is`/`as` e `implements` em `.sts`. */
import { __implements, __interface } from "../compiler/helpers";
import { EventDispatcher } from "../events/EventDispatcher";
import type { IEventDispatcher as EventDispatcherContract } from "../events/IEventDispatcher";

export interface RuntimeInterface<T> {
  new (...args: any[]): T;
  prototype: T;
}

export interface IEventDispatcher extends EventDispatcherContract {}
export const IEventDispatcher: RuntimeInterface<IEventDispatcher> = __interface("IEventDispatcher");

__implements(EventDispatcher, [IEventDispatcher]);
