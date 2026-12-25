import { Rectangle } from "../geom/Rectangle";
import type { Matrix } from "../geom/Matrix";

type Seg =
  | ["M", number, number]
  | ["L", number, number]
  | ["Q", number, number, number, number]
  | ["C", number, number, number, number, number, number];

type M6 = { a: number; b: number; c: number; d: number; tx: number; ty: number };

type Paint =
  | { kind: "color"; color: number; alpha: number }
  | {
      kind: "gradient";
      type: string;
      colors: number[];
      alphas: number[];
      ratios: number[];
      matrix: M6;
      spread: string;
      focal: number;
    }
  | { kind: "bitmap"; bitmap: { _source: CanvasImageSource }; matrix: M6; repeat: boolean; smooth: boolean };

interface LineStyle {
  thickness: number;
  paint: Paint;
  scaleMode: string;
  caps: CanvasLineCap;
  joints: CanvasLineJoin;
  miterLimit: number;
}

interface Stroke {
  style: LineStyle;
  path: Seg[];
}

interface Layer {
  fill: Paint | null;
  path: Seg[];
  strokes: Stroke[];
}

/** Metade do lado da caixa de gradiente do Flash (1638.4 px). */
const G = 819.2;
const KAPPA = 0.5522847498307936;
/** Períodos extras usados para emular spread reflect/repeat. */
const PERIODS = 8;

export function _rgba(color: number, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${(color >>> 16) & 255},${(color >>> 8) & 255},${color & 255},${a})`;
}

const copyMatrix = (m: M6 | null | undefined): M6 =>
  m ? { a: m.a, b: m.b, c: m.c, d: m.d, tx: m.tx, ty: m.ty } : { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

const newLayer = (fill: Paint | null): Layer => ({ fill, path: [], strokes: [] });

function trace(ctx: CanvasRenderingContext2D, path: Seg[]): void {
  let sx = NaN;
  let sy = NaN;
  for (let i = 0; i < path.length; i++) {
    const s = path[i]!;
    if (s[0] === "M") {
      ctx.moveTo(s[1], s[2]);
      sx = s[1];
      sy = s[2];
      continue;
    }
    if (s[0] === "L") ctx.lineTo(s[1], s[2]);
    else if (s[0] === "Q") ctx.quadraticCurveTo(s[1], s[2], s[3], s[4]);
    else ctx.bezierCurveTo(s[1], s[2], s[3], s[4], s[5], s[6]);
    // fecha subcaminhos que voltam ao início, para as junções ficarem corretas
    const next = path[i + 1];
    if ((!next || next[0] === "M") && s[s.length - 2] === sx && s[s.length - 1] === sy) ctx.closePath();
  }
}

function flatten(path: Seg[]): number[][] {
  const polys: number[][] = [];
  let poly: number[] = [];
  let x = 0;
  let y = 0;
  const STEPS = 24;
  for (const s of path) {
    if (s[0] === "M") {
      poly = [s[1], s[2]];
      polys.push(poly);
    } else if (s[0] === "L") {
      poly.push(s[1], s[2]);
    } else {
      for (let i = 1; i <= STEPS; i++) {
        const t = i / STEPS;
        const u = 1 - t;
        if (s[0] === "Q") {
          poly.push(u * u * x + 2 * u * t * s[1] + t * t * s[3], u * u * y + 2 * u * t * s[2] + t * t * s[4]);
        } else {
          poly.push(
            u * u * u * x + 3 * u * u * t * s[1] + 3 * u * t * t * s[3] + t * t * t * s[5],
            u * u * u * y + 3 * u * u * t * s[2] + 3 * u * t * t * s[4] + t * t * t * s[6],
          );
        }
      }
    }
    x = s[s.length - 2] as number;
    y = s[s.length - 1] as number;
  }
  return polys;
}

/** Parâmetros em (0,1) onde a derivada da Bézier se anula (um eixo). */
function extrema(p: number[]): number[] {
  const out: number[] = [];
  const add = (t: number) => {
    if (t > 0 && t < 1) out.push(t);
  };
  if (p.length === 3) {
    const d = p[0]! - 2 * p[1]! + p[2]!;
    if (d !== 0) add((p[0]! - p[1]!) / d);
  } else {
    const a = -p[0]! + 3 * p[1]! - 3 * p[2]! + p[3]!;
    const b = 2 * (p[0]! - 2 * p[1]! + p[2]!);
    const c = p[1]! - p[0]!;
    if (Math.abs(a) < 1e-9) {
      if (b !== 0) add(-c / b);
    } else {
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        add((-b + Math.sqrt(disc)) / (2 * a));
        add((-b - Math.sqrt(disc)) / (2 * a));
      }
    }
  }
  return out;
}

function bezier(p: number[], t: number): number {
  const q = p.slice();
  for (let n = q.length - 1; n > 0; n--) for (let i = 0; i < n; i++) q[i] = q[i]! + (q[i + 1]! - q[i]!) * t;
  return q[0]!;
}

type Box = [number, number, number, number];

function boundPath(path: Seg[], pad: number, box: Box): void {
  let x = 0;
  let y = 0;
  const addX = (v: number) => {
    box[0] = Math.min(box[0], v - pad);
    box[2] = Math.max(box[2], v + pad);
  };
  const addY = (v: number) => {
    box[1] = Math.min(box[1], v - pad);
    box[3] = Math.max(box[3], v + pad);
  };
  for (let i = 0; i < path.length; i++) {
    const s = path[i]!;
    const ex = s[s.length - 2] as number;
    const ey = s[s.length - 1] as number;
    // um moveTo isolado não entra nos limites
    if (s[0] !== "M") {
      addX(x);
      addY(y);
      addX(ex);
      addY(ey);
      if (s[0] !== "L") {
        const xs = [x];
        const ys = [y];
        for (let k = 1; k < s.length; k += 2) {
          xs.push(s[k] as number);
          ys.push(s[k + 1] as number);
        }
        for (const t of extrema(xs)) addX(bezier(xs, t));
        for (const t of extrema(ys)) addY(bezier(ys, t));
      }
    }
    x = ex;
    y = ey;
  }
}

function stops(colors: number[], alphas: number[], ratios: number[]): [number, string][] {
  return colors.map((c, i) => [
    Math.max(0, Math.min(1, (ratios[i] ?? 255) / 255)),
    _rgba(c, alphas[i] ?? 1),
  ]);
}

/** Repete as paradas `count` vezes (spread reflect/repeat); devolve paradas em 0..1. */
function spreadStops(base: [number, string][], spread: string, count: number): [number, string][] {
  const out: [number, string][] = [];
  for (let i = 0; i < count; i++) {
    const mirrored = spread === "reflect" && i % 2 === 1;
    const list = mirrored ? base.map(([o, c]) => [1 - o, c] as [number, string]).reverse() : base;
    for (const [o, c] of list) out.push([Math.min(1, (i + o) / count), c]);
  }
  return out;
}

export class Graphics {
  private _layers: Layer[] = [];
  private _fill: Paint | null = null;
  private _line: LineStyle | null = null;
  private _x = 0;
  private _y = 0;
  /** Início do subcaminho atual do preenchimento. */
  private _startX = 0;
  private _startY = 0;
  private _boundsCache: (Rectangle | undefined)[] = [];
  private _polyCache: { fill: number[][]; strokes: { half: number; polys: number[][] }[] }[] | null = null;
  /** @internal Fator dispositivo/CSS, usado por linhas com LineScaleMode.NONE. */
  static _pixelRatio = 1;

  clear(): void {
    this._layers = [];
    this._fill = null;
    this._line = null;
    this._x = this._y = this._startX = this._startY = 0;
    this._dirty();
  }

  beginFill(color: number, alpha = 1): void {
    this._begin({ kind: "color", color: color >>> 0, alpha });
  }

  beginGradientFill(
    type: string,
    colors: number[],
    alphas: number[],
    ratios: number[],
    matrix: Matrix | null = null,
    spreadMethod = "pad",
    _interpolationMethod = "rgb",
    focalPointRatio = 0,
  ): void {
    this._begin(this._gradient(type, colors, alphas, ratios, matrix, spreadMethod, focalPointRatio));
  }

  beginBitmapFill(
    bitmap: { _source: CanvasImageSource },
    matrix: Matrix | null = null,
    repeat = true,
    smooth = false,
  ): void {
    if (!bitmap) throw new TypeError("Parameter bitmap must be non-null.");
    this._begin({ kind: "bitmap", bitmap, matrix: copyMatrix(matrix), repeat, smooth });
  }

  endFill(): void {
    this._closeFill();
    this._fill = null;
    this._layers.push(newLayer(null));
    this._dirty();
  }

  lineStyle(
    thickness = NaN,
    color = 0,
    alpha = 1,
    _pixelHinting = false,
    scaleMode = "normal",
    caps: string | null = null,
    joints: string | null = null,
    miterLimit = 3,
  ): void {
    if (thickness === undefined || Number.isNaN(thickness)) {
      this._line = null;
      return;
    }
    this._line = {
      thickness: Math.max(0, Math.min(255, thickness)),
      paint: { kind: "color", color: color >>> 0, alpha },
      scaleMode,
      caps: caps === "none" ? "butt" : caps === "square" ? "square" : "round",
      joints: (joints as CanvasLineJoin | null) ?? "round",
      miterLimit,
    };
  }

  lineGradientStyle(
    type: string,
    colors: number[],
    alphas: number[],
    ratios: number[],
    matrix: Matrix | null = null,
    spreadMethod = "pad",
    _interpolationMethod = "rgb",
    focalPointRatio = 0,
  ): void {
    if (!this._line) return;
    this._line = {
      ...this._line,
      paint: this._gradient(type, colors, alphas, ratios, matrix, spreadMethod, focalPointRatio),
    };
  }

  moveTo(x: number, y: number): void {
    this._closeFill();
    this._x = this._startX = x;
    this._y = this._startY = y;
  }

  lineTo(x: number, y: number): void {
    this._add(["L", x, y]);
  }

  curveTo(controlX: number, controlY: number, anchorX: number, anchorY: number): void {
    this._add(["Q", controlX, controlY, anchorX, anchorY]);
  }

  cubicCurveTo(
    controlX1: number,
    controlY1: number,
    controlX2: number,
    controlY2: number,
    anchorX: number,
    anchorY: number,
  ): void {
    this._add(["C", controlX1, controlY1, controlX2, controlY2, anchorX, anchorY]);
  }

  drawRect(x: number, y: number, width: number, height: number): void {
    this.moveTo(x, y);
    this.lineTo(x + width, y);
    this.lineTo(x + width, y + height);
    this.lineTo(x, y + height);
    this.lineTo(x, y);
  }

  drawRoundRect(
    x: number,
    y: number,
    width: number,
    height: number,
    ellipseWidth: number,
    ellipseHeight: number = NaN,
  ): void {
    const eh = Number.isNaN(ellipseHeight) ? ellipseWidth : ellipseHeight;
    const rx = Math.min(Math.abs(ellipseWidth) / 2, Math.abs(width) / 2);
    const ry = Math.min(Math.abs(eh) / 2, Math.abs(height) / 2);
    if (!rx || !ry) return this.drawRect(x, y, width, height);
    const r = x + width;
    const b = y + height;
    const kx = rx * (1 - KAPPA);
    const ky = ry * (1 - KAPPA);
    this.moveTo(r, b - ry);
    this.cubicCurveTo(r, b - ky, r - kx, b, r - rx, b);
    this.lineTo(x + rx, b);
    this.cubicCurveTo(x + kx, b, x, b - ky, x, b - ry);
    this.lineTo(x, y + ry);
    this.cubicCurveTo(x, y + ky, x + kx, y, x + rx, y);
    this.lineTo(r - rx, y);
    this.cubicCurveTo(r - kx, y, r, y + ky, r, y + ry);
    this.lineTo(r, b - ry);
  }

  drawCircle(x: number, y: number, radius: number): void {
    this.drawEllipse(x - radius, y - radius, radius * 2, radius * 2);
  }

  drawEllipse(x: number, y: number, width: number, height: number): void {
    const rx = width / 2;
    const ry = height / 2;
    const cx = x + rx;
    const cy = y + ry;
    const kx = rx * KAPPA;
    const ky = ry * KAPPA;
    this.moveTo(cx + rx, cy);
    this.cubicCurveTo(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry);
    this.cubicCurveTo(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy);
    this.cubicCurveTo(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry);
    this.cubicCurveTo(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy);
  }

  /** Coordenadas UV são ignoradas: os triângulos usam o preenchimento atual. */
  drawTriangles(
    vertices: ArrayLike<number>,
    indices: ArrayLike<number> | null = null,
    _uvtData: ArrayLike<number> | null = null,
    culling = "none",
  ): void {
    const count = indices ? indices.length : vertices.length / 2;
    for (let i = 0; i + 2 < count; i += 3) {
      const p = [0, 1, 2].map((k) => {
        const v = indices ? indices[i + k]! : i + k;
        return [vertices[v * 2]!, vertices[v * 2 + 1]!] as const;
      });
      const [a, b, c] = p as [readonly [number, number], readonly [number, number], readonly [number, number]];
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if ((culling === "positive" && cross > 0) || (culling === "negative" && cross < 0)) continue;
      this.moveTo(a[0], a[1]);
      this.lineTo(b[0], b[1]);
      this.lineTo(c[0], c[1]);
      this.lineTo(a[0], a[1]);
    }
  }

  /** `commands` usa os códigos de GraphicsPathCommand do AS3; o preenchimento é sempre evenOdd. */
  drawPath(commands: ArrayLike<number>, data: ArrayLike<number>, _winding = "evenOdd"): void {
    let i = 0;
    const n = () => data[i++]!;
    for (let c = 0; c < commands.length; c++) {
      switch (commands[c]) {
        case 1:
          this.moveTo(n(), n());
          break;
        case 2:
          this.lineTo(n(), n());
          break;
        case 3:
          this.curveTo(n(), n(), n(), n());
          break;
        case 4:
          i += 2;
          this.moveTo(n(), n());
          break;
        case 5:
          i += 2;
          this.lineTo(n(), n());
          break;
        case 6:
          this.cubicCurveTo(n(), n(), n(), n(), n(), n());
          break;
      }
    }
  }

  copyFrom(source: Graphics): void {
    this._layers = structuredCloneLayers(source._layers);
    this._fill = source._fill;
    this._line = source._line;
    this._x = source._x;
    this._y = source._y;
    this._startX = source._startX;
    this._startY = source._startY;
    this._dirty();
  }

  /** @internal */
  _render(ctx: CanvasRenderingContext2D): void {
    for (const layer of this._layers) {
      if (layer.fill && layer.path.length) {
        ctx.beginPath();
        trace(ctx, layer.path);
        this._paintFill(ctx, layer.fill);
      }
      for (const stroke of layer.strokes) {
        ctx.beginPath();
        trace(ctx, stroke.path);
        this._paintStroke(ctx, stroke.style);
      }
    }
  }

  /** @internal Acrescenta ao caminho atual do contexto a área desenhada (para máscaras). */
  _tracePath(ctx: CanvasRenderingContext2D): void {
    for (const layer of this._layers) {
      if (layer.fill) trace(ctx, layer.path);
      else for (const stroke of layer.strokes) trace(ctx, stroke.path);
    }
  }

  /** @internal */
  _getBounds(includeStrokes = true): Rectangle {
    const key = includeStrokes ? 1 : 0;
    let r = this._boundsCache[key];
    if (!r) {
      const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const layer of this._layers) {
        if (layer.fill) boundPath(layer.path, 0, box);
        for (const s of layer.strokes) boundPath(s.path, includeStrokes ? s.style.thickness / 2 : 0, box);
      }
      r =
        box[0] > box[2]
          ? new Rectangle(0, 0, 0, 0)
          : new Rectangle(box[0], box[1], box[2] - box[0], box[3] - box[1]);
      this._boundsCache[key] = r;
    }
    return new Rectangle(r.x, r.y, r.width, r.height);
  }

  /** @internal Teste geométrico: preenchimentos (even-odd) e proximidade das linhas. */
  _hitTest(x: number, y: number): boolean {
    this._polyCache ??= this._layers.map((l) => ({
      fill: l.fill ? flatten(l.path) : [],
      strokes: l.strokes.map((s) => ({ half: Math.max(s.style.thickness, 1) / 2, polys: flatten(s.path) })),
    }));
    for (const layer of this._polyCache) {
      let inside = false;
      for (const p of layer.fill) {
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
          const yi = p[i + 1]!;
          const yj = p[j + 1]!;
          if (yi > y !== yj > y && x < ((p[j]! - p[i]!) * (y - yi)) / (yj - yi) + p[i]!) inside = !inside;
        }
      }
      if (inside) return true;
      for (const s of layer.strokes) {
        for (const p of s.polys) {
          for (let i = 2; i < p.length; i += 2) {
            const ax = p[i - 2]!;
            const ay = p[i - 1]!;
            const dx = p[i]! - ax;
            const dy = p[i + 1]! - ay;
            const len = dx * dx + dy * dy;
            const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
            if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= s.half) return true;
          }
        }
      }
    }
    return false;
  }

  private _dirty(): void {
    this._boundsCache = [];
    this._polyCache = null;
  }

  private _begin(fill: Paint): void {
    this._closeFill();
    this._fill = fill;
    this._layers.push(newLayer(fill));
    this._startX = this._x;
    this._startY = this._y;
    this._dirty();
  }

  /** Fecha o subcaminho preenchido (a aresta de fechamento também recebe a linha). */
  private _closeFill(): void {
    const layer = this._layers[this._layers.length - 1];
    if (!this._fill || !layer || !layer.path.length) return;
    if (this._x !== this._startX || this._y !== this._startY) this._add(["L", this._startX, this._startY]);
  }

  private _add(seg: Seg): void {
    let layer = this._layers[this._layers.length - 1];
    if (!layer) this._layers.push((layer = newLayer(this._fill)));
    if (this._fill) this._extend(layer.path, seg);
    if (this._line) {
      let stroke = layer.strokes[layer.strokes.length - 1];
      if (!stroke || stroke.style !== this._line) layer.strokes.push((stroke = { style: this._line, path: [] }));
      this._extend(stroke.path, seg);
    }
    this._x = seg[seg.length - 2] as number;
    this._y = seg[seg.length - 1] as number;
    this._dirty();
  }

  private _extend(path: Seg[], seg: Seg): void {
    const last = path[path.length - 1];
    if (!last || last[last.length - 2] !== this._x || last[last.length - 1] !== this._y) {
      path.push(["M", this._x, this._y]);
    }
    path.push(seg);
  }

  private _gradient(
    type: string,
    colors: number[],
    alphas: number[],
    ratios: number[],
    matrix: Matrix | null,
    spread: string,
    focal: number,
  ): Paint {
    return {
      kind: "gradient",
      type,
      colors: colors.slice(),
      alphas: alphas.slice(),
      ratios: ratios.slice(),
      matrix: copyMatrix(matrix),
      spread,
      focal: Math.max(-1, Math.min(1, focal)),
    };
  }

  private _canvasGradient(
    ctx: CanvasRenderingContext2D,
    p: Extract<Paint, { kind: "gradient" }>,
    geometry: { cx: number; cy: number; ux: number; uy: number; radius: number },
  ): CanvasGradient {
    const { cx, cy, ux, uy, radius } = geometry;
    let list = stops(p.colors, p.alphas, p.ratios);
    const repeat = p.spread === "reflect" || p.spread === "repeat";
    let gradient: CanvasGradient;
    if (p.type === "radial") {
      const n = repeat ? PERIODS : 1;
      if (repeat) list = spreadStops(list, p.spread, n);
      const fx = cx + ux * p.focal * 0.99;
      const fy = cy + uy * p.focal * 0.99;
      gradient = ctx.createRadialGradient(fx, fy, 0, cx, cy, radius * n);
    } else {
      // período central = [-1, 1]; com spread, estende PERIODS períodos para cada lado
      const n = repeat ? PERIODS : 0;
      if (repeat) list = spreadStops(list, p.spread, 2 * n + 1);
      gradient = ctx.createLinearGradient(
        cx - ux * (1 + 2 * n),
        cy - uy * (1 + 2 * n),
        cx + ux * (1 + 2 * n),
        cy + uy * (1 + 2 * n),
      );
    }
    for (const [offset, color] of list) gradient.addColorStop(offset, color);
    return gradient;
  }

  private _paintFill(ctx: CanvasRenderingContext2D, paint: Paint): void {
    if (paint.kind === "color") {
      ctx.fillStyle = _rgba(paint.color, paint.alpha);
      ctx.fill("evenodd");
      return;
    }
    const m = paint.matrix;
    if (m.a * m.d - m.b * m.c === 0) return;
    // O caminho já foi construído no espaço local; a matriz passa a afetar só a pintura.
    ctx.save();
    ctx.transform(m.a, m.b, m.c, m.d, m.tx, m.ty);
    if (paint.kind === "gradient") {
      ctx.fillStyle = this._canvasGradient(ctx, paint, { cx: 0, cy: 0, ux: G, uy: 0, radius: G });
      ctx.fill("evenodd");
    } else {
      const pattern = ctx.createPattern(paint.bitmap._source, paint.repeat ? "repeat" : "no-repeat");
      if (pattern) {
        ctx.imageSmoothingEnabled = paint.smooth;
        ctx.fillStyle = pattern;
        ctx.fill("evenodd");
      }
    }
    ctx.restore();
  }

  private _paintStroke(ctx: CanvasRenderingContext2D, style: LineStyle): void {
    const paint = style.paint;
    if (paint.kind === "color") {
      ctx.strokeStyle = _rgba(paint.color, paint.alpha);
    } else if (paint.kind === "gradient") {
      const m = paint.matrix;
      ctx.strokeStyle = this._canvasGradient(ctx, paint, {
        cx: m.tx,
        cy: m.ty,
        ux: m.a * G,
        uy: m.b * G,
        radius: (G * (Math.hypot(m.a, m.b) + Math.hypot(m.c, m.d))) / 2 || 1,
      });
    }
    let width = style.thickness || 1;
    if (style.scaleMode === "none" && typeof ctx.getTransform === "function") {
      const t = ctx.getTransform();
      const scale = Math.sqrt(Math.abs(t.a * t.d - t.b * t.c)) / Graphics._pixelRatio;
      if (scale) width /= scale;
    }
    ctx.lineWidth = width;
    ctx.lineCap = style.caps;
    ctx.lineJoin = style.joints;
    ctx.miterLimit = style.miterLimit;
    ctx.stroke();
  }
}

function structuredCloneLayers(layers: Layer[]): Layer[] {
  return layers.map((l) => ({
    fill: l.fill,
    path: l.path.slice(),
    strokes: l.strokes.map((s) => ({ style: s.style, path: s.path.slice() })),
  }));
}
