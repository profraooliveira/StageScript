import type { ColorTransform } from "../geom/ColorTransform";
import { Matrix } from "../geom/Matrix";
import type { Point } from "../geom/Point";
import { Rectangle } from "../geom/Rectangle";
import { Bitmap } from "./Bitmap";
import type { DisplayObject } from "./DisplayObject";

interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

const COMPOSITE: Record<string, GlobalCompositeOperation> = {
  add: "lighter",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  darken: "darken",
  lighten: "lighten",
  difference: "difference",
  hardlight: "hard-light",
  erase: "destination-out",
};

/**
 * Pixels de um bitmap. Com DOM, vive num canvas offscreen; sem DOM, num Uint8ClampedArray
 * RGBA (não pré-multiplicado). Sem DOM não há rasterização vetorial: `draw` de um
 * DisplayObject compõe apenas os Bitmaps da árvore.
 */
export class BitmapData {
  private _width: number;
  private _height: number;
  private _transparent: boolean;
  private _canvas: HTMLCanvasElement | null = null;
  private _ctx: CanvasRenderingContext2D | null = null;
  private _buffer: Uint8ClampedArray | null = null;
  private _locked: ImageData | null = null;
  private _disposed = false;

  constructor(width: number, height: number, transparent = true, fillColor = 0xffffffff) {
    width = Math.trunc(width);
    height = Math.trunc(height);
    if (!(width > 0 && height > 0)) throw new Error("ArgumentError: BitmapData inválido.");
    this._width = width;
    this._height = height;
    this._transparent = transparent;
    if (typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (ctx) {
        this._canvas = canvas;
        this._ctx = ctx;
      }
    }
    if (!this._ctx) this._buffer = new Uint8ClampedArray(width * height * 4);
    this.fillRect(this.rect, fillColor);
  }

  /** @internal Cria a partir de uma imagem já carregada. */
  static _fromImage(image: CanvasImageSource & { width: unknown; height: unknown }): BitmapData {
    const img = image as { naturalWidth?: number; naturalHeight?: number; width: unknown; height: unknown };
    const data = new BitmapData(
      img.naturalWidth || Number(img.width) || 1,
      img.naturalHeight || Number(img.height) || 1,
      true,
      0,
    );
    data._ctx?.drawImage(image, 0, 0);
    return data;
  }

  get width(): number {
    this._check();
    return this._width;
  }

  get height(): number {
    this._check();
    return this._height;
  }

  get transparent(): boolean {
    this._check();
    return this._transparent;
  }

  get rect(): Rectangle {
    return new Rectangle(0, 0, this.width, this.height);
  }

  /** @internal Fonte para drawImage/createPattern; vazio (falsy) sem DOM ou após dispose. */
  get _source(): CanvasImageSource {
    // Sem DOM não há canvas; nesse caso nada é desenhado e o valor é null.
    return this._canvas!;
  }

  getPixel(x: number, y: number): number {
    return this.getPixel32(x, y) & 0xffffff;
  }

  getPixel32(x: number, y: number): number {
    this._check();
    x = Math.trunc(x);
    y = Math.trunc(y);
    if (x < 0 || y < 0 || x >= this._width || y >= this._height) return 0;
    const p = this._read({ x, y, w: 1, h: 1 });
    return ((p[3]! << 24) | (p[0]! << 16) | (p[1]! << 8) | p[2]!) >>> 0;
  }

  setPixel(x: number, y: number, color: number): void {
    const alpha = this.getPixel32(x, y) >>> 24;
    this._put(x, y, ((alpha << 24) | (color & 0xffffff)) >>> 0);
  }

  setPixel32(x: number, y: number, color: number): void {
    this._check();
    this._put(x, y, color >>> 0);
  }

  fillRect(rect: Rectangle, color: number): void {
    this._check();
    const area = this._clip(rect.x, rect.y, rect.width, rect.height);
    if (!area) return;
    const a = this._transparent ? (color >>> 24) & 255 : 255;
    const rgba = [(color >>> 16) & 255, (color >>> 8) & 255, color & 255, a];
    const data = new Uint8ClampedArray(area.w * area.h * 4);
    for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
    this._write(area, data);
  }

  copyPixels(
    sourceBitmapData: BitmapData,
    sourceRect: Rectangle,
    destPoint: Point,
    alphaBitmapData: BitmapData | null = null,
    alphaPoint: Point | null = null,
    mergeAlpha = false,
  ): void {
    this._check();
    const src = sourceBitmapData._clip(sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height);
    if (!src) return;
    const dx = Math.trunc(destPoint.x) + (src.x - Math.trunc(sourceRect.x));
    const dy = Math.trunc(destPoint.y) + (src.y - Math.trunc(sourceRect.y));
    const dst = this._clip(dx, dy, src.w, src.h);
    if (!dst) return;
    const from = { x: src.x + (dst.x - dx), y: src.y + (dst.y - dy), w: dst.w, h: dst.h };
    const input = sourceBitmapData._read(from);
    const output = this._read(dst);
    const ax = Math.trunc(alphaPoint?.x ?? 0) + (from.x - Math.trunc(sourceRect.x));
    const ay = Math.trunc(alphaPoint?.y ?? 0) + (from.y - Math.trunc(sourceRect.y));
    // Como no AS3: destino opaco sempre mescla pelo alpha da origem.
    const merge = mergeAlpha || !this._transparent;
    for (let row = 0; row < dst.h; row++) {
      for (let col = 0; col < dst.w; col++) {
        const i = (row * dst.w + col) * 4;
        let alpha = input[i + 3]!;
        if (alphaBitmapData) alpha = (alpha * (alphaBitmapData.getPixel32(ax + col, ay + row) >>> 24)) / 255;
        if (merge) blend(output, i, input[i]!, input[i + 1]!, input[i + 2]!, alpha);
        else {
          output[i] = input[i]!;
          output[i + 1] = input[i + 1]!;
          output[i + 2] = input[i + 2]!;
          output[i + 3] = alpha;
        }
      }
    }
    this._write(dst, output);
  }

  colorTransform(rect: Rectangle, colorTransform: ColorTransform): void {
    this._check();
    const area = this._clip(rect.x, rect.y, rect.width, rect.height);
    if (!area) return;
    const data = this._read(area);
    const c = colorTransform;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = data[i]! * c.redMultiplier + c.redOffset;
      data[i + 1] = data[i + 1]! * c.greenMultiplier + c.greenOffset;
      data[i + 2] = data[i + 2]! * c.blueMultiplier + c.blueOffset;
      data[i + 3] = this._transparent ? data[i + 3]! * c.alphaMultiplier + c.alphaOffset : 255;
    }
    this._write(area, data);
  }

  /** Como no AS3, a transformação do próprio objeto de origem é ignorada; só `matrix` vale. */
  draw(
    source: DisplayObject | BitmapData,
    matrix: Matrix | null = null,
    colorTransform: ColorTransform | null = null,
    blendMode: string | null = null,
    clipRect: Rectangle | null = null,
    smoothing = false,
  ): void {
    this._check();
    const m = matrix ?? new Matrix();
    if (colorTransform) {
      const layer = new BitmapData(this._width, this._height, true, 0);
      layer.draw(source, m, null, null, null, smoothing);
      layer.colorTransform(layer.rect, colorTransform);
      this.draw(layer, null, null, blendMode, clipRect);
      layer.dispose();
      return;
    }
    const ctx = this._ctx;
    if (ctx) {
      this._flush();
      ctx.save();
      if (clipRect) {
        ctx.beginPath();
        ctx.rect(clipRect.x, clipRect.y, clipRect.width, clipRect.height);
        ctx.clip();
      }
      ctx.imageSmoothingEnabled = smoothing;
      ctx.globalCompositeOperation = COMPOSITE[blendMode ?? ""] ?? "source-over";
      ctx.setTransform(m.a, m.b, m.c, m.d, m.tx, m.ty);
      if (source instanceof BitmapData) {
        if (source._source) ctx.drawImage(source._source, 0, 0);
      } else {
        source._renderTree(ctx, 1, false);
      }
      ctx.restore();
      if (this._locked) this._locked = ctx.getImageData(0, 0, this._width, this._height);
    } else if (source instanceof BitmapData) {
      this._composite(source, source.rect, m, clipRect, 1);
    } else {
      this._compositeTree(source, m, clipRect, 1);
    }
  }

  clone(): BitmapData {
    this._check();
    const copy = new BitmapData(this._width, this._height, this._transparent, 0);
    const all = { x: 0, y: 0, w: this._width, h: this._height };
    copy._write(all, this._read(all));
    return copy;
  }

  dispose(): void {
    this._disposed = true;
    if (this._canvas) this._canvas.width = this._canvas.height = 0;
    this._canvas = null;
    this._ctx = null;
    this._buffer = null;
    this._locked = null;
  }

  lock(): void {
    this._check();
    if (this._ctx && !this._locked) this._locked = this._ctx.getImageData(0, 0, this._width, this._height);
  }

  unlock(_changeRect: Rectangle | null = null): void {
    this._check();
    this._flush();
    this._locked = null;
  }

  private _check(): void {
    if (this._disposed) throw new Error("ArgumentError: BitmapData inválido (dispose).");
  }

  private _flush(): void {
    if (this._ctx && this._locked) this._ctx.putImageData(this._locked, 0, 0);
  }

  private _put(x: number, y: number, argb: number): void {
    x = Math.trunc(x);
    y = Math.trunc(y);
    if (x < 0 || y < 0 || x >= this._width || y >= this._height) return;
    const a = this._transparent ? argb >>> 24 : 255;
    this._write(
      { x, y, w: 1, h: 1 },
      new Uint8ClampedArray([(argb >>> 16) & 255, (argb >>> 8) & 255, argb & 255, a]),
    );
  }

  private _clip(x: number, y: number, w: number, h: number): Area | null {
    const x0 = Math.max(0, Math.trunc(x));
    const y0 = Math.max(0, Math.trunc(y));
    const x1 = Math.min(this._width, Math.trunc(x) + Math.trunc(w));
    const y1 = Math.min(this._height, Math.trunc(y) + Math.trunc(h));
    return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }

  private _read(a: Area): Uint8ClampedArray {
    if (this._ctx && !this._locked) return this._ctx.getImageData(a.x, a.y, a.w, a.h).data;
    const source = this._locked?.data ?? this._buffer!;
    const out = new Uint8ClampedArray(a.w * a.h * 4);
    for (let row = 0; row < a.h; row++) {
      const start = ((a.y + row) * this._width + a.x) * 4;
      out.set(source.subarray(start, start + a.w * 4), row * a.w * 4);
    }
    return out;
  }

  private _write(a: Area, data: Uint8ClampedArray): void {
    if (this._ctx && !this._locked) {
      const image = this._ctx.createImageData(a.w, a.h);
      image.data.set(data);
      this._ctx.putImageData(image, a.x, a.y);
      return;
    }
    const target = this._locked?.data ?? this._buffer!;
    for (let row = 0; row < a.h; row++) {
      target.set(data.subarray(row * a.w * 4, (row + 1) * a.w * 4), ((a.y + row) * this._width + a.x) * 4);
    }
  }

  /** Composição por vizinho mais próximo (só no modo em memória). */
  private _composite(
    source: BitmapData,
    region: Rectangle,
    m: Matrix,
    clipRect: Rectangle | null,
    alpha: number,
  ): void {
    const det = m.a * m.d - m.b * m.c;
    const bounds = clipRect
      ? this._clip(clipRect.x, clipRect.y, clipRect.width, clipRect.height)
      : { x: 0, y: 0, w: this._width, h: this._height };
    if (!det || !bounds) return;
    const input = source._read({ x: 0, y: 0, w: source.width, h: source.height });
    const output = this._read(bounds);
    for (let row = 0; row < bounds.h; row++) {
      for (let col = 0; col < bounds.w; col++) {
        const px = bounds.x + col + 0.5 - m.tx;
        const py = bounds.y + row + 0.5 - m.ty;
        const u = Math.floor((m.d * px - m.c * py) / det);
        const v = Math.floor((m.a * py - m.b * px) / det);
        if (u < 0 || v < 0 || u >= region.width || v >= region.height) continue;
        const sx = u + region.x;
        const sy = v + region.y;
        if (sx >= source.width || sy >= source.height) continue;
        const j = (sy * source.width + sx) * 4;
        const i = (row * bounds.w + col) * 4;
        blend(output, i, input[j]!, input[j + 1]!, input[j + 2]!, input[j + 3]! * alpha);
      }
    }
    this._write(bounds, output);
  }

  private _compositeTree(obj: DisplayObject, m: Matrix, clipRect: Rectangle | null, alpha: number): void {
    if (obj instanceof Bitmap && obj.bitmapData) {
      this._composite(obj.bitmapData, obj._sourceRect ?? obj.bitmapData.rect, m, clipRect, alpha);
    }
    for (const child of obj._displayChildren()) {
      if (!child.visible) continue;
      const combined = child._localMatrix();
      combined.concat(m);
      this._compositeTree(child, combined, clipRect, alpha * child.alpha);
    }
  }
}

/** Source-over em RGBA não pré-multiplicado; `alpha` de 0 a 255. */
function blend(out: Uint8ClampedArray, i: number, r: number, g: number, b: number, alpha: number): void {
  const sa = alpha / 255;
  const da = (out[i + 3]! / 255) * (1 - sa);
  const a = sa + da;
  if (a === 0) return;
  out[i] = (r * sa + out[i]! * da) / a;
  out[i + 1] = (g * sa + out[i + 1]! * da) / a;
  out[i + 2] = (b * sa + out[i + 2]! * da) / a;
  out[i + 3] = a * 255;
}
