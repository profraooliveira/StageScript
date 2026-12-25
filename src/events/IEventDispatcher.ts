import type { Event } from "./Event";

export interface IEventDispatcher {
  addEventListener(type: string, listener: (event: any) => void, useCapture?: boolean, priority?: number, useWeakReference?: boolean): void;
  removeEventListener(type: string, listener: (event: any) => void, useCapture?: boolean): void;
  dispatchEvent(event: Event): boolean;
  hasEventListener(type: string): boolean;
  willTrigger(type: string): boolean;
}
