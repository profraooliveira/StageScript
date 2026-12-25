import { describe, expect, it } from "vitest";
import { Shape } from "../src/display/Shape";
import { Sprite } from "../src/display/Sprite";
import { Stage } from "../src/display/Stage";
import { Event } from "../src/events/Event";

const named = (name: string) => Object.assign(new Sprite(), { name });

describe("lista de exibição", () => {
  it("adiciona, reordena, troca e remove", () => {
    const root = new Sprite();
    const [a, b, c] = [named("a"), named("b"), named("c")];
    root.addChild(a);
    root.addChild(c);
    root.addChildAt(b, 1);
    const order = () => [0, 1, 2].map((i) => root.getChildAt(i).name).join("");
    expect(order()).toBe("abc");
    root.addChild(a);
    expect(order()).toBe("bca");
    root.swapChildren(b, a);
    expect(order()).toBe("acb");
    root.setChildIndex(b, 0);
    expect(order()).toBe("bac");
    expect(root.getChildByName("c")).toBe(c);
    expect(root.contains(c)).toBe(true);
    expect(root.removeChildAt(0)).toBe(b);
    root.removeChildren();
    expect(root.numChildren).toBe(0);
    expect(a.parent).toBeNull();
  });

  it("lança os mesmos erros do AS3 e faz reparenting", () => {
    const a = new Sprite();
    const b = new Sprite();
    a.addChild(b);
    expect(() => a.getChildAt(1)).toThrow(RangeError);
    expect(() => a.addChildAt(new Sprite(), 5)).toThrow(RangeError);
    expect(() => a.addChild(a)).toThrow();
    expect(() => b.addChild(a)).toThrow();
    expect(() => a.removeChild(new Sprite())).toThrow();
    expect(() => a.addChild(null as never)).toThrow(TypeError);
    expect(() => a.addChild(new Stage())).toThrow();
    const c = new Sprite();
    c.addChild(b);
    expect(a.numChildren).toBe(0);
    expect(b.parent).toBe(c);
  });

  it("dispara ADDED/REMOVED e ADDED_TO_STAGE/REMOVED_FROM_STAGE na ordem do AS3", () => {
    const stage = new Stage();
    const parent = named("p");
    const child = named("c");
    parent.addChild(child);
    const log: string[] = [];
    for (const o of [parent, child]) {
      for (const type of [Event.ADDED, Event.ADDED_TO_STAGE, Event.REMOVED, Event.REMOVED_FROM_STAGE]) {
        o.addEventListener(type, (e: Event) => {
          if (e.target === o) {
            expect(e.bubbles).toBe(type === Event.ADDED || type === Event.REMOVED);
            if (type === Event.REMOVED_FROM_STAGE) expect(o.stage).toBe(stage);
            log.push(`${type}:${o.name}`);
          }
        });
      }
    }
    stage.addChild(parent);
    expect(log).toEqual(["added:p", "addedToStage:p", "addedToStage:c"]);
    expect(child.stage).toBe(stage);
    expect(child.root).toBe(parent);
    log.length = 0;
    stage.removeChild(parent);
    expect(log).toEqual(["removed:p", "removedFromStage:p", "removedFromStage:c"]);
    expect(child.stage).toBeNull();
    expect(child.root).toBeNull();
  });

  it("aceita filho adicionado dentro de ADDED_TO_STAGE sem evento duplicado", () => {
    const stage = new Stage();
    const parent = new Sprite();
    const late = new Sprite();
    let count = 0;
    late.addEventListener(Event.ADDED_TO_STAGE, () => count++);
    parent.addEventListener(Event.ADDED_TO_STAGE, () => parent.addChild(late));
    stage.addChild(parent);
    expect(count).toBe(1);
  });

  it("getObjectsUnderPoint devolve do fundo para o topo", () => {
    const stage = new Stage();
    const box = () => {
      const s = new Shape();
      s.graphics.beginFill(0);
      s.graphics.drawRect(0, 0, 10, 10);
      return s;
    };
    const [a, b] = [stage.addChild(box()), stage.addChild(box())];
    b.x = 5;
    expect(stage.getObjectsUnderPoint({ x: 7, y: 5 } as never)).toEqual([a, b]);
  });
});
