import { describe, expect, it } from "vitest";
import { Event } from "../src/events/Event";
import { EventDispatcher } from "../src/events/EventDispatcher";
import { EventPhase } from "../src/events/EventPhase";
import { MouseEvent } from "../src/events/MouseEvent";
import { ErrorEvent } from "../src/events/ErrorEvent";
import { IOErrorEvent } from "../src/events/IOErrorEvent";

class Node extends EventDispatcher {
  constructor(public name: string, public parent: Node | null = null) { super(); }
}

function chain() {
  const root = new Node("root");
  const mid = new Node("mid", root);
  const leaf = new Node("leaf", mid);
  const log: string[] = [];
  for (const n of [root, mid, leaf]) {
    for (const capture of [true, false]) {
      n.addEventListener("x", (e: Event) => {
        expect(e.target).toBe(leaf);
        expect(e.currentTarget).toBe(n);
        log.push(`${n.name}:${e.eventPhase}`);
      }, capture);
    }
  }
  return { root, mid, leaf, log };
}

describe("fluxo de eventos", () => {
  it("captura, alvo e bolha", () => {
    const { leaf, log } = chain();
    leaf.dispatchEvent(new Event("x", true));
    expect(log).toEqual(["root:1", "mid:1", "leaf:2", "mid:3", "root:3"]);
  });

  it("sem bubbles não sobe", () => {
    const { leaf, log } = chain();
    leaf.dispatchEvent(new Event("x"));
    expect(log).toEqual(["root:1", "mid:1", "leaf:2"]);
  });

  it("broadcast ignora a cadeia", () => {
    const { root, leaf } = chain();
    let n = 0;
    root.addEventListener(Event.ENTER_FRAME, () => n++, true);
    leaf.dispatchEvent(new Event(Event.ENTER_FRAME));
    expect(n).toBe(0);
  });

  it("stopPropagation termina o nó atual; immediate para na hora", () => {
    for (const immediate of [false, true]) {
      const { root, leaf } = chain();
      const log: number[] = [];
      root.addEventListener("y", () => log.push(3), false);
      leaf.addEventListener("y", (e: Event) => {
        log.push(1);
        if (immediate) e.stopImmediatePropagation(); else e.stopPropagation();
      });
      leaf.addEventListener("y", () => log.push(2));
      leaf.dispatchEvent(new Event("y", true));
      expect(log).toEqual(immediate ? [1] : [1, 2]);
    }
  });

  it("prioridade, ordem de inclusão, duplicata e remoção durante o despacho", () => {
    const d = new EventDispatcher();
    const log: string[] = [];
    const c = () => log.push("c");
    d.addEventListener("x", () => log.push("a"));
    d.addEventListener("x", () => { log.push("b"); d.removeEventListener("x", c); }, false, 5);
    d.addEventListener("x", c);
    d.addEventListener("x", c, false, 100);
    d.dispatchEvent(new Event("x"));
    expect(log).toEqual(["b", "a", "c"]);
    log.length = 0;
    d.dispatchEvent(new Event("x"));
    expect(log).toEqual(["b", "a"]);
  });

  it("re-despacho clona; preventDefault e retorno", () => {
    const a = new EventDispatcher();
    const b = new EventDispatcher();
    let second: Event | undefined;
    a.addEventListener("x", (e: Event) => { b.dispatchEvent(e); });
    b.addEventListener("x", (e: Event) => { second = e; });
    const original = new Event("x", false, true);
    expect(a.dispatchEvent(original)).toBe(true);
    expect(second).not.toBe(original);
    expect(second!.target).toBe(b);
    expect(original.target).toBe(a);
    a.addEventListener("z", (e: Event) => e.preventDefault());
    expect(a.dispatchEvent(new Event("z", false, true))).toBe(false);
    expect(a.dispatchEvent(new Event("z"))).toBe(true);
  });

  it("willTrigger, hasEventListener e alvo delegado", () => {
    const { leaf, root } = chain();
    root.addEventListener("w", () => {});
    expect(leaf.hasEventListener("w")).toBe(false);
    expect(leaf.willTrigger("w")).toBe(true);
    const proxy = new EventDispatcher();
    const d = new EventDispatcher(proxy);
    let target: unknown;
    d.addEventListener("x", (e: Event) => { target = e.target; });
    d.dispatchEvent(new Event("x"));
    expect(target).toBe(proxy);
  });

  it("subclasses: clone, padrões e toString", () => {
    const m = new MouseEvent(MouseEvent.CLICK);
    expect(m.bubbles).toBe(true);
    m.stageX = 7;
    expect(m.clone().stageX).toBe(7);
    const io = new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, "falhou", 2);
    expect(io).toBeInstanceOf(ErrorEvent);
    expect(io.clone()).toBeInstanceOf(IOErrorEvent);
    expect(io.clone().errorID).toBe(2);
    expect(new Event("x").toString()).toBe('[Event type="x" bubbles=false cancelable=false eventPhase=2]');
    expect(EventPhase.AT_TARGET).toBe(2);
    expect(Event.CONTEXT3D_CREATE).toBe("context3DCreate");
    expect(Event.ADDED_TO_STAGE).toBe("addedToStage");
  });
});
