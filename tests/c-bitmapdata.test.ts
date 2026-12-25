import { describe, expect, it } from "vitest";
import { Bitmap } from "../src/display/Bitmap";
import { BitmapData } from "../src/display/BitmapData";
import { Sprite } from "../src/display/Sprite";
import { ColorTransform } from "../src/geom/ColorTransform";
import { Matrix } from "../src/geom/Matrix";
import { Point } from "../src/geom/Point";
import { Rectangle } from "../src/geom/Rectangle";

describe("BitmapData em memória", () => {
  it("dimensões, preenchimento e pixels", () => {
    const b = new BitmapData(4, 3);
    expect([b.width, b.height, b.transparent, b.rect.width]).toEqual([4, 3, true, 4]);
    expect(b.getPixel32(0, 0)).toBe(0xffffffff);
    b.setPixel32(1, 1, 0x80ff0000);
    expect(b.getPixel32(1, 1)).toBe(0x80ff0000);
    b.setPixel(1, 1, 0x00ff00);
    expect(b.getPixel32(1, 1)).toBe(0x8000ff00);
    expect(b.getPixel(1, 1)).toBe(0x00ff00);
    expect(b.getPixel32(10, 10)).toBe(0);
    expect(() => new BitmapData(0, 1)).toThrow();
  });

  it("opaco ignora alpha", () => {
    const b = new BitmapData(2, 2, false, 0x123456);
    expect(b.getPixel32(0, 0)).toBe(0xff123456);
    b.setPixel32(0, 0, 0x00abcdef);
    expect(b.getPixel32(0, 0)).toBe(0xffabcdef);
  });

  it("fillRect, copyPixels, clone, lock, dispose", () => {
    const src = new BitmapData(2, 2, true, 0xff0000ff);
    const dst = new BitmapData(4, 4, true, 0);
    dst.lock();
    dst.fillRect(new Rectangle(-1, -1, 2, 2), 0xffff0000);
    dst.unlock();
    dst.copyPixels(src, src.rect, new Point(3, 3));
    expect([dst.getPixel32(0, 0), dst.getPixel32(1, 1), dst.getPixel32(3, 3)]).toEqual([0xffff0000, 0, 0xff0000ff]);
    const copy = dst.clone();
    copy.setPixel32(0, 0, 0);
    expect(dst.getPixel32(0, 0)).toBe(0xffff0000);
    dst.dispose();
    expect(() => dst.width).toThrow();
  });

  it("draw de BitmapData com matriz e ColorTransform", () => {
    const src = new BitmapData(1, 1, true, 0xffff0000);
    const dst = new BitmapData(4, 4, true, 0);
    dst.draw(src, new Matrix(2, 0, 0, 2, 1, 1));
    expect([dst.getPixel32(0, 0), dst.getPixel32(1, 1), dst.getPixel32(2, 2), dst.getPixel32(3, 3)]).toEqual([
      0, 0xffff0000, 0xffff0000, 0,
    ]);
    dst.draw(src, null, new ColorTransform(0, 1, 1, 1, 0, 255, 0, 0));
    expect(dst.getPixel32(0, 0)).toBe(0xff00ff00);
  });

  it("draw de DisplayObject ignora a transformação dele e usa a dos filhos", () => {
    const holder = new Sprite();
    holder.x = 100;
    const bitmap = new Bitmap(new BitmapData(1, 1, true, 0xff00ff00));
    bitmap.x = 2;
    holder.addChild(bitmap);
    const dst = new BitmapData(4, 1, true, 0);
    dst.draw(holder);
    expect([dst.getPixel32(0, 0), dst.getPixel32(2, 0)]).toEqual([0, 0xff00ff00]);
  });
});

describe("BitmapData em memória: beginBitmapFill", () => {
  it("é aceito pelo Graphics", () => {
    const holder = new Sprite();
    holder.graphics.beginBitmapFill(new BitmapData(2, 2));
    holder.graphics.drawRect(0, 0, 4, 4);
    expect(holder.width).toBe(4);
  });
});
