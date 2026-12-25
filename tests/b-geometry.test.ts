import { describe, expect, it } from "vitest";
import { Shape } from "../src/display/Shape";
import { Sprite } from "../src/display/Sprite";
import { Stage } from "../src/display/Stage";
import { Matrix } from "../src/geom/Matrix";
import { Point } from "../src/geom/Point";
import { Rectangle } from "../src/geom/Rectangle";

function square(size = 100) {
  const s = new Shape();
  s.graphics.beginFill(0xff0000);
  s.graphics.drawRect(0, 0, size, size);
  s.graphics.endFill();
  return s;
}

const rect = (r: Rectangle) => [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 1000) / 1000);

describe("transformações, limites e colisão", () => {
  it("width/height seguem a escala e podem ser atribuídos", () => {
    const s = square();
    s.scaleX = 2;
    expect([s.width, s.height]).toEqual([200, 100]);
    s.width = 50;
    s.height = 25;
    expect([s.scaleX, s.scaleY]).toEqual([0.5, 0.25]);
    s.scaleX = 0;
    s.width = 300;
    expect(s.scaleX).toBe(3);
  });

  it("rotação é normalizada e afeta os limites no pai", () => {
    const parent = new Sprite();
    const s = parent.addChild(square(10));
    s.rotation = 450;
    s.x = 100;
    expect(s.rotation).toBe(90);
    expect(rect(s.getBounds(parent))).toEqual([90, 0, 10, 10]);
    expect(rect(s.getBounds(s))).toEqual([0, 0, 10, 10]);
    expect(rect(parent.getBounds(parent))).toEqual([90, 0, 10, 10]);
  });

  it("getRect ignora a espessura da linha", () => {
    const s = new Shape();
    s.graphics.lineStyle(10, 0);
    s.graphics.drawRect(0, 0, 20, 20);
    expect(rect(s.getBounds(s))).toEqual([-5, -5, 30, 30]);
    expect(rect(s.getRect(s))).toEqual([0, 0, 20, 20]);
  });

  it("globalToLocal/localToGlobal através da hierarquia", () => {
    const stage = new Stage();
    const a = stage.addChild(new Sprite());
    const b = a.addChild(new Sprite());
    a.x = 10;
    a.scaleX = a.scaleY = 2;
    b.x = 5;
    b.rotation = 90;
    const g = b.localToGlobal(new Point(1, 0));
    expect([g.x, g.y]).toEqual([20, 2]);
    const l = b.globalToLocal(g);
    expect(l.x).toBeCloseTo(1);
    expect(l.y).toBeCloseTo(0);
    stage._injectMouse("mouseMove", g.x, g.y);
    expect(b.mouseX).toBeCloseTo(1);
    expect(b.transform.concatenatedMatrix.tx).toBeCloseTo(20);
  });

  it("transform.matrix preserva inclinação e sincroniza x/y/escala", () => {
    const s = square();
    s.transform.matrix = new Matrix(2, 0, 1, 1, 7, 8);
    expect([s.x, s.y, s.scaleX]).toEqual([7, 8, 2]);
    s.x = 9;
    const m = s.transform.matrix;
    expect([m.a, m.c, m.tx]).toEqual([2, 1, 9]);
    const c = s.transform.colorTransform;
    c.alphaMultiplier = 0.5;
    s.transform.colorTransform = c;
    expect(s.alpha).toBe(0.5);
  });

  it("hitTestPoint com e sem shapeFlag e hitTestObject", () => {
    const stage = new Stage();
    const c = stage.addChild(new Shape());
    c.graphics.beginFill(0);
    c.graphics.drawCircle(50, 50, 50);
    expect(c.hitTestPoint(2, 2)).toBe(true);
    expect(c.hitTestPoint(2, 2, true)).toBe(false);
    expect(c.hitTestPoint(50, 1, true)).toBe(true);
    const other = stage.addChild(square(10));
    other.x = 99;
    expect(c.hitTestObject(other)).toBe(true);
    other.x = 101;
    expect(c.hitTestObject(other)).toBe(false);
  });

  it("Graphics: limites de curva, buraco even-odd e linha aberta", () => {
    const s = new Shape();
    s.graphics.lineStyle(2, 0);
    s.graphics.moveTo(0, 0);
    s.graphics.curveTo(50, 100, 100, 0);
    expect(rect(s.getRect(s))).toEqual([0, 0, 100, 50]);
    expect(s.graphics._hitTest(50, 50)).toBe(true);
    expect(s.graphics._hitTest(50, 10)).toBe(false);
    s.graphics.clear();
    expect(s.width).toBe(0);
    s.graphics.beginFill(0);
    s.graphics.drawRect(0, 0, 30, 30);
    s.graphics.drawRect(10, 10, 10, 10);
    expect(s.graphics._hitTest(5, 5)).toBe(true);
    expect(s.graphics._hitTest(15, 15)).toBe(false);
  });

  it("scrollRect recorta limites e desloca o conteúdo", () => {
    const stage = new Stage();
    const s = stage.addChild(square(100));
    s.scrollRect = new Rectangle(50, 50, 20, 20);
    expect([s.width, s.height]).toEqual([20, 20]);
    expect(s.localToGlobal(new Point(50, 50)).x).toBe(0);
    expect(s.hitTestPoint(10, 10, true)).toBe(true);
    expect(s.hitTestPoint(30, 10, true)).toBe(false);
  });
});
