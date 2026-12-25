import { Event } from "./Event";
import { EventPhase } from "./EventPhase";
import type { IEventDispatcher } from "./IEventDispatcher";

type Listener = (event: any) => void;
interface Entry { listener: Listener; useCapture: boolean; priority: number }

const BROADCAST = new Set<string>([Event.ENTER_FRAME, Event.EXIT_FRAME, Event.RENDER, Event.ACTIVATE, Event.DEACTIVATE]);

export class EventDispatcher implements IEventDispatcher {
  /** @internal Arrays são imutáveis: cada alteração cria outro, então o despacho em andamento não muda. */
  _listeners: Map<string, Entry[]> = new Map();
  /** @internal */
  _dispatchTarget: IEventDispatcher | null;

  constructor(target: IEventDispatcher | null = null) {
    this._dispatchTarget = target;
  }

  addEventListener(type: string, listener: Listener, useCapture = false, priority = 0, _useWeakReference = false): void {
    if (typeof listener !== "function") throw new TypeError("O parâmetro listener deve ser uma função.");
    const list = this._listeners.get(type) ?? [];
    if (list.some((e) => e.listener === listener && e.useCapture === useCapture)) return;
    let index = list.findIndex((e) => e.priority < priority);
    if (index < 0) index = list.length;
    const next = list.slice();
    next.splice(index, 0, { listener, useCapture, priority });
    this._listeners.set(type, next);
  }

  removeEventListener(type: string, listener: Listener, useCapture = false): void {
    const list = this._listeners.get(type);
    if (!list) return;
    const next = list.filter((e) => e.listener !== listener || e.useCapture !== useCapture);
    if (next.length) this._listeners.set(type, next);
    else this._listeners.delete(type);
  }

  hasEventListener(type: string): boolean {
    return this._listeners.has(type);
  }

  willTrigger(type: string): boolean {
    let node: any = this;
    while (node) {
      if (node.hasEventListener?.(type)) return true;
      node = node.parent;
    }
    return false;
  }

  dispatchEvent(event: Event): boolean {
    const e = event._target !== null ? event.clone() : event;
    const target: any = this._dispatchTarget ?? this;
    e._target = target;
    e._stopped = e._immediateStopped = false;

    const ancestors: any[] = [];
    if (!BROADCAST.has(e.type)) {
      for (let node = (this as any).parent; node; node = node.parent) ancestors.push(node);
    }

    for (let i = ancestors.length - 1; i >= 0 && !e._stopped; i--) {
      EventDispatcher._invoke(ancestors[i], ancestors[i], e, EventPhase.CAPTURING_PHASE);
    }
    if (!e._stopped) EventDispatcher._invoke(this, target, e, EventPhase.AT_TARGET);
    if (e.bubbles) {
      for (let i = 0; i < ancestors.length && !e._stopped; i++) {
        EventDispatcher._invoke(ancestors[i], ancestors[i], e, EventPhase.BUBBLING_PHASE);
      }
    }
    return !e._defaultPrevented;
  }

  /** @internal */
  static _invoke(node: any, currentTarget: any, e: Event, phase: number): void {
    const list: Entry[] | undefined = node._listeners?.get(e.type);
    if (!list) return;
    const capture = phase === EventPhase.CAPTURING_PHASE;
    for (const entry of list) {
      if (entry.useCapture !== capture) continue;
      // reatribuídos a cada chamada: um listener pode despachar outros eventos
      e._currentTarget = currentTarget;
      e._eventPhase = phase;
      if (BROADCAST.has(e.type)) {
        // eventos de quadro: como o erro não capturado do Flash, um listener não derruba os outros
        try {
          entry.listener.call(undefined, e);
        } catch (error) {
          console.error(error);
        }
      } else entry.listener.call(undefined, e);
      if (e._immediateStopped) break;
    }
  }
}
