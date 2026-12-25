import { describe, expect, it } from "vitest";
import { SimpleButton } from "../src/display/SimpleButton";
import { Shape } from "../src/display/Shape";
import { Sprite } from "../src/display/Sprite";
import { Stage } from "../src/display/Stage";
import type { FocusEvent } from "../src/events/FocusEvent";
import { KeyboardEvent } from "../src/events/KeyboardEvent";
import { MouseEvent } from "../src/events/MouseEvent";
import { Rectangle } from "../src/geom/Rectangle";
import { fakeCanvas } from "./b-fakes";

function box<T extends Sprite | Shape>(o: T, size = 100): T {
  o.graphics.beginFill(0);
  o.graphics.drawRect(0, 0, size, size);
  return o;
}

describe("mouse", () => {
  it("borbulha do alvo até o stage com localX/stageX", () => {
    const stage = new Stage();
    const parent = stage.addChild(new Sprite());
    const child = parent.addChild(box(new Sprite()));
    parent.x = 10;
    const log: unknown[] = [];
    for (const o of [child, parent, stage]) {
      o.addEventListener(MouseEvent.CLICK, (e: MouseEvent) =>
        log.push([e.currentTarget === o, e.target === child, e.localX, e.stageX, e.eventPhase]),
      );
    }
    stage._injectMouse(MouseEvent.MOUSE_DOWN, 30, 5);
    stage._injectMouse(MouseEvent.MOUSE_UP, 30, 5);
    expect(log).toEqual([
      [true, true, 20, 30, 2],
      [true, true, 20, 30, 3],
      [true, true, 20, 30, 3],
    ]);
  });

  it("respeita ordem, visible, mouseEnabled, mouseChildren, máscara e hitArea", () => {
    const stage = new Stage();
    const below = stage.addChild(box(new Sprite()));
    const above = stage.addChild(new Sprite());
    const inner = above.addChild(box(new Sprite()));
    let target: unknown;
    stage.addEventListener(MouseEvent.CLICK, (e: MouseEvent) => (target = e.target));
    const click = () => {
      stage._injectMouse(MouseEvent.CLICK, 5, 5);
      return target;
    };
    expect(click()).toBe(inner);
    above.mouseChildren = false;
    expect(click()).toBe(above);
    above.mouseEnabled = false;
    expect(click()).toBe(below);
    above.mouseEnabled = above.mouseChildren = true;
    inner.mouseEnabled = false;
    expect(click()).toBe(below);
    above.addChild(box(new Shape()));
    expect(click()).toBe(above);
    above.visible = false;
    expect(click()).toBe(below);
    const mask = box(new Shape(), 2);
    below.mask = mask;
    expect(click()).toBe(stage);
    below.mask = null;
    const area = box(new Sprite(), 2);
    area.visible = false;
    below.hitArea = area;
    expect(click()).toBe(stage);
  });

  it("MOUSE_OVER/OUT, ROLL_OVER/OUT, duplo clique e buttonMode", () => {
    const { canvas } = fakeCanvas(200, 200);
    const stage = new Stage(canvas);
    const a = stage.addChild(box(new Sprite(), 50));
    a.buttonMode = true;
    const b = a.addChild(box(new Sprite(), 10));
    const log: string[] = [];
    for (const t of [MouseEvent.MOUSE_OVER, MouseEvent.MOUSE_OUT, MouseEvent.ROLL_OVER, MouseEvent.ROLL_OUT]) {
      a.addEventListener(t, (e: MouseEvent) => log.push(`${t}:${e.target === a ? "a" : "b"}`));
    }
    stage._injectMouse(MouseEvent.MOUSE_MOVE, 30, 30);
    expect(canvas.style.cursor).toBe("pointer");
    expect(log).toEqual(["rollOver:a", "mouseOver:a"]);
    log.length = 0;
    stage._injectMouse(MouseEvent.MOUSE_MOVE, 5, 5);
    expect(log).toEqual(["mouseOut:a", "mouseOver:b"]);
    log.length = 0;
    stage._injectMouse(MouseEvent.MOUSE_MOVE, 150, 150);
    expect(log).toEqual(["mouseOut:b", "rollOut:a"]);
    expect(canvas.style.cursor).toBe("");

    const clicks: string[] = [];
    b.doubleClickEnabled = true;
    b.addEventListener(MouseEvent.CLICK, () => clicks.push("click"));
    b.addEventListener(MouseEvent.DOUBLE_CLICK, () => clicks.push("double"));
    for (const time of [0, 100]) {
      stage._injectMouse(MouseEvent.MOUSE_DOWN, 5, 5, { time });
      stage._injectMouse(MouseEvent.MOUSE_UP, 5, 5, { time });
    }
    expect(clicks).toEqual(["click", "double"]);
  });

  it("SimpleButton troca de estado e usa hitTestState", () => {
    const stage = new Stage();
    const [up, over, down, hit] = [10, 10, 10, 40].map((s) => box(new Shape(), s));
    const button = stage.addChild(new SimpleButton(up, over, down, hit));
    stage._injectMouse(MouseEvent.MOUSE_MOVE, 30, 30);
    expect(button._displayChildren()).toEqual([over]);
    stage._injectMouse(MouseEvent.MOUSE_DOWN, 30, 30);
    expect(button._displayChildren()).toEqual([down]);
    stage._injectMouse(MouseEvent.MOUSE_UP, 30, 30);
    stage._injectMouse(MouseEvent.MOUSE_MOVE, 90, 90);
    expect(button._displayChildren()).toEqual([up]);
    expect(button.width).toBe(10);
  });

  it("startDrag com limites, stopDrag e dropTarget", () => {
    const stage = new Stage();
    const target = stage.addChild(box(new Sprite()));
    target.x = 200;
    const drag = stage.addChild(box(new Sprite(), 10));
    stage._injectMouse(MouseEvent.MOUSE_MOVE, 4, 4);
    drag.startDrag(false, new Rectangle(0, 0, 250, 50));
    stage._injectMouse(MouseEvent.MOUSE_MOVE, 224, 90);
    expect([drag.x, drag.y]).toEqual([220, 50]);
    expect(drag.dropTarget).toBe(target);
    drag.stopDrag();
    stage._injectMouse(MouseEvent.MOUSE_MOVE, 1, 1);
    expect(drag.x).toBe(220);
  });

  it("converte coordenadas do DOM considerando posição e escala do canvas", () => {
    const { canvas } = fakeCanvas(100, 100, 200, 200);
    const stage = new Stage(canvas, { width: 100, height: 100 });
    canvas.dispatchEvent(Object.assign(new globalThis.Event("pointermove"), { clientX: 110, clientY: 60 }));
    expect([stage.mouseX, stage.mouseY]).toEqual([50, 20]);
  });
});

describe("teclado e foco", () => {
  it("vai para o foco e borbulha até o stage", () => {
    const stage = new Stage();
    const s = stage.addChild(box(new Sprite()));
    const log: unknown[] = [];
    stage.addEventListener(KeyboardEvent.KEY_DOWN, (e: KeyboardEvent) => log.push([e.target, e.keyCode]));
    s.addEventListener("focusOut", (e: FocusEvent) => log.push(e.type));
    stage._injectKey(KeyboardEvent.KEY_DOWN, 37);
    stage._injectMouse(MouseEvent.MOUSE_DOWN, 5, 5);
    expect(stage.focus).toBe(s);
    stage._injectKey(KeyboardEvent.KEY_DOWN, 39);
    stage.focus = null;
    expect(log).toEqual([[stage, 37], [s, 39], "focusOut"]);
  });
});
