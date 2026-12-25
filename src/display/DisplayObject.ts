import { Event } from "../events/Event";
import { EventDispatcher } from "../events/EventDispatcher";
import { ColorTransform } from "../geom/ColorTransform";
import { changesColor, drawColored } from "./colorLayer";
import { Matrix } from "../geom/Matrix";
import { Point } from "../geom/Point";
import { Rectangle } from "../geom/Rectangle";
import { Transform } from "../geom/Transform";
import type { DisplayObjectContainer } from "./DisplayObjectContainer";
import type { Stage } from "./Stage";

/** @internal [minX, minY, maxX, maxY] */
export type Box = [number, number, number, number];

/** @internal Inversa que não produz Infinity para matrizes singulares. */
export function _invert(m: Matrix): Matrix {
  const det = m.a * m.d - m.b * m.c;
  if (det === 0) return new Matrix(0, 0, 0, 0, -m.tx, -m.ty);
  return new Matrix(
    m.d / det,
    -m.b / det,
    -m.c / det,
    m.a / det,
    (m.c * m.ty - m.d * m.tx) / det,
    (m.b * m.tx - m.a * m.ty) / det,
  );
}

const BROADCAST = [Event.ENTER_FRAME, Event.EXIT_FRAME, Event.RENDER] as string[];

const COMPOSITE: Record<string, GlobalCompositeOperation> = {
  layer: "source-over",
  multiply: "multiply",
  screen: "screen",
  lighten: "lighten",
  darken: "darken",
  difference: "difference",
  invert: "difference",
  subtract: "difference",
  add: "lighter",
  alpha: "destination-in",
  erase: "destination-out",
  overlay: "overlay",
  hardlight: "hard-light",
};

let instanceCount = 0;

const normalizeAngle = (deg: number): number => {
  const r = deg % 360;
  return r > 180 ? r - 360 : r < -180 ? r + 360 : r;
};

export class DisplayObject extends EventDispatcher {
  /** @internal Instâncias com listener de ENTER_FRAME/EXIT_FRAME/RENDER. */
  static readonly _broadcast = new Set<DisplayObject>();

  /** @internal */ _parent: DisplayObjectContainer | null = null;
  /** @internal */ _stage: Stage | null = null;
  /** @internal Stage que a próxima instância criada (a document class, em `run`) enxerga já no construtor. */
  static _nextDocumentStage: Stage | null = null;
  /** @internal */ _documentStage: Stage | null = DisplayObject._takeDocumentStage();

  private static _takeDocumentStage(): Stage | null {
    const stage = DisplayObject._nextDocumentStage;
    DisplayObject._nextDocumentStage = null;
    return stage;
  }
  /** @internal Objeto do qual este é máscara. */ _maskOwner: DisplayObject | null = null;
  private _leavingStage = false;

  name: string = `instance${++instanceCount}`;
  cacheAsBitmap = false;
  blendMode = "normal";

  private _x = 0;
  private _y = 0;
  private _scaleX = 1;
  private _scaleY = 1;
  private _rotation = 0;
  private _skewed: Matrix | null = null;
  private _alpha = 1;
  private _visible = true;
  private _mask: DisplayObject | null = null;
  private _scrollRect: Rectangle | null = null;
  private _filters: unknown[] = [];
  private _colorTransform: ColorTransform | null = null;
  private _transform: Transform | null = null;

  // Propriedades 3D: apenas armazenadas (o render 2D as ignora).
  z = 0;
  rotationX = 0;
  rotationY = 0;
  scaleZ = 1;

  get parent(): DisplayObjectContainer | null {
    return this._parent;
  }
  get stage(): Stage | null {
    return this._stage ?? this._documentStage;
  }
  /** Filho direto do Stage que contém este objeto (a document class); null fora do palco. */
  get root(): DisplayObject | null {
    const stage = this._stage as DisplayObject | null;
    if (!stage) return this._documentStage ? this : null;
    let o: DisplayObject = this;
    while (o._parent && o._parent !== stage) o = o._parent;
    return o;
  }

  get x(): number {
    return this._x;
  }
  set x(v: number) {
    this._x = v;
  }
  get y(): number {
    return this._y;
  }
  set y(v: number) {
    this._y = v;
  }
  get scaleX(): number {
    return this._scaleX;
  }
  set scaleX(v: number) {
    this._scaleX = v;
    this._skewed = null;
  }
  get scaleY(): number {
    return this._scaleY;
  }
  set scaleY(v: number) {
    this._scaleY = v;
    this._skewed = null;
  }
  get rotation(): number {
    return this._rotation;
  }
  set rotation(v: number) {
    this._rotation = normalizeAngle(v);
    this._skewed = null;
  }
  get rotationZ(): number {
    return this.rotation;
  }
  set rotationZ(v: number) {
    this.rotation = v;
  }
  get alpha(): number {
    return this._alpha;
  }
  set alpha(v: number) {
    this._alpha = v;
  }
  get visible(): boolean {
    return this._visible;
  }
  set visible(v: boolean) {
    this._visible = v;
  }

  get width(): number {
    const b = this._boxWith(this._localMatrix());
    return b ? b[2] - b[0] : 0;
  }
  set width(v: number) {
    if (!(v >= 0)) return;
    const local = this._boxWith(new Matrix());
    if (!local || local[2] === local[0]) return;
    const current = this.width;
    this.scaleX = current ? this._scaleX * (v / current) : v / (local[2] - local[0]);
  }
  get height(): number {
    const b = this._boxWith(this._localMatrix());
    return b ? b[3] - b[1] : 0;
  }
  set height(v: number) {
    if (!(v >= 0)) return;
    const local = this._boxWith(new Matrix());
    if (!local || local[3] === local[1]) return;
    const current = this.height;
    this.scaleY = current ? this._scaleY * (v / current) : v / (local[3] - local[1]);
  }

  get mask(): DisplayObject | null {
    return this._mask;
  }
  set mask(value: DisplayObject | null) {
    if (this._mask) this._mask._maskOwner = null;
    if (value) {
      if (value._maskOwner) value._maskOwner._mask = null;
      value._maskOwner = this;
    }
    this._mask = value;
  }

  get scrollRect(): Rectangle | null {
    const r = this._scrollRect;
    return r ? new Rectangle(r.x, r.y, r.width, r.height) : null;
  }
  set scrollRect(r: Rectangle | null) {
    this._scrollRect = r ? new Rectangle(r.x, r.y, r.width, r.height) : null;
  }

  /** Armazenados; o render ainda não os aplica. */
  get filters(): unknown[] {
    return this._filters.slice();
  }
  set filters(value: unknown[] | null) {
    this._filters = value ? value.slice() : [];
  }

  get transform(): Transform {
    return (this._transform ??= new Transform(this));
  }
  set transform(value: Transform) {
    this._setMatrix(value.matrix);
    this._setColorTransform(value.colorTransform);
  }

  get mouseX(): number {
    return this.globalToLocal(this._mousePoint()).x;
  }
  get mouseY(): number {
    return this.globalToLocal(this._mousePoint()).y;
  }

  private _mousePoint(): Point {
    return new Point(this._stage?._mouseX ?? 0, this._stage?._mouseY ?? 0);
  }

  // ----- transformações -----

  /** @internal Matriz própria (cópia), como transform.matrix. */
  _getMatrix(): Matrix {
    const s = this._skewed;
    if (s) return new Matrix(s.a, s.b, s.c, s.d, this.x, this.y);
    const r = (this._rotation * Math.PI) / 180;
    const cos = this._rotation === 0 ? 1 : Math.cos(r);
    const sin = this._rotation === 0 ? 0 : Math.sin(r);
    return new Matrix(
      cos * this._scaleX,
      sin * this._scaleX,
      0 - sin * this._scaleY,
      cos * this._scaleY,
      this.x,
      this.y,
    );
  }

  /** @internal */
  _setMatrix(m: Matrix): void {
    this.x = m.tx;
    this.y = m.ty;
    const det = m.a * m.d - m.b * m.c;
    this._scaleX = Math.hypot(m.a, m.b);
    this._scaleY = Math.hypot(m.c, m.d) * (det < 0 ? -1 : 1);
    this._rotation = (Math.atan2(m.b, m.a) * 180) / Math.PI;
    this._skewed = m.clone();
  }

  /** @internal Espaço do conteúdo → espaço do pai (inclui o deslocamento do scrollRect). */
  _localMatrix(): Matrix {
    const m = this._getMatrix();
    const r = this._scrollRect;
    if (r) {
      m.tx -= m.a * r.x + m.c * r.y;
      m.ty -= m.b * r.x + m.d * r.y;
    }
    return m;
  }

  /** @internal */
  _concatenatedMatrix(): Matrix {
    return this._matrixTo(null);
  }

  private _matrixTo(target: DisplayObject | null): Matrix {
    const m = new Matrix();
    let o: DisplayObject | null = this;
    for (; o && o !== target; o = o._parent) m.concat(o._localMatrix());
    if (!o && target) m.concat(_invert(target._concatenatedMatrix()));
    return m;
  }

  globalToLocal(point: Point): Point {
    return _invert(this._concatenatedMatrix()).transformPoint(point);
  }
  localToGlobal(point: Point): Point {
    return this._concatenatedMatrix().transformPoint(point);
  }

  /** @internal */
  _getColorTransform(): ColorTransform {
    const c = this._colorTransform;
    return new ColorTransform(
      c?.redMultiplier ?? 1,
      c?.greenMultiplier ?? 1,
      c?.blueMultiplier ?? 1,
      this.alpha,
      c?.redOffset ?? 0,
      c?.greenOffset ?? 0,
      c?.blueOffset ?? 0,
      c?.alphaOffset ?? 0,
    );
  }

  /** @internal `alphaMultiplier` vira o `alpha`; cores e offsets são aplicados no desenho (colorLayer). */
  _setColorTransform(c: ColorTransform): void {
    this._colorTransform = new ColorTransform(
      c.redMultiplier,
      c.greenMultiplier,
      c.blueMultiplier,
      c.alphaMultiplier,
      c.redOffset,
      c.greenOffset,
      c.blueOffset,
      c.alphaOffset,
    );
    this.alpha = c.alphaMultiplier;
  }

  // ----- ganchos para subclasses -----

  /** @internal Desenha o conteúdo próprio no espaço local. */
  _renderSelf(_ctx: CanvasRenderingContext2D): void {}

  /** @internal Limites do conteúdo próprio; vazio se não houver. */
  _getSelfBounds(): Rectangle {
    return new Rectangle(0, 0, 0, 0);
  }

  /** @internal Como _getSelfBounds, mas sem a espessura das linhas (getRect). */
  _getSelfRect(): Rectangle {
    return this._getSelfBounds();
  }

  /** @internal */
  _hitTestSelf(_localX: number, _localY: number): boolean {
    return false;
  }

  /** @internal */
  _advanceFrame(): void {}

  /** @internal Área própria acrescentada ao caminho atual (usado por máscaras). */
  _tracePath(ctx: CanvasRenderingContext2D): void {
    const r = this._getSelfBounds();
    if (r.width > 0 && r.height > 0) ctx.rect(r.x, r.y, r.width, r.height);
  }

  /** @internal Filhos desenhados, medidos e avançados. */
  _displayChildren(): readonly DisplayObject[] {
    return [];
  }

  /** @internal Filhos que acompanham este objeto no palco. */
  _stageChildren(): readonly DisplayObject[] {
    return [];
  }

  /** @internal Propaga o stage e dispara ADDED_TO_STAGE / REMOVED_FROM_STAGE. */
  _setStage(stage: Stage | null): void {
    this._documentStage = null;
    if (this._stage === stage) return;
    if (stage) {
      this._stage = stage;
      this.dispatchEvent(new Event(Event.ADDED_TO_STAGE));
      for (const c of this._stageChildren().slice()) {
        if (this._stage === stage && c._parent === (this as DisplayObject)) c._setStage(stage);
      }
    } else {
      if (this._leavingStage) return;
      this._leavingStage = true;
      try {
        this.dispatchEvent(new Event(Event.REMOVED_FROM_STAGE));
        for (const c of this._stageChildren().slice()) c._setStage(null);
      } finally {
        this._stage = null;
        this._leavingStage = false;
      }
    }
  }

  // ----- limites e testes de colisão -----

  /** @internal Acumula em `box` os limites da subárvore, `m` levando deste espaço ao alvo. */
  _addBounds(m: Matrix, box: Box, strokes: boolean): void {
    const add = (r: Rectangle) => {
      for (let i = 0; i < 4; i++) {
        const px = i & 1 ? r.x + r.width : r.x;
        const py = i & 2 ? r.y + r.height : r.y;
        const x = m.a * px + m.c * py + m.tx;
        const y = m.b * px + m.d * py + m.ty;
        box[0] = Math.min(box[0], x);
        box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x);
        box[3] = Math.max(box[3], y);
      }
    };
    if (this._scrollRect) {
      add(this._scrollRect);
      return;
    }
    const own = strokes ? this._getSelfBounds() : this._getSelfRect();
    if (own.width > 0 || own.height > 0) add(own);
    for (const c of this._displayChildren()) {
      const cm = c._localMatrix();
      cm.concat(m);
      c._addBounds(cm, box, strokes);
    }
  }

  private _boxWith(m: Matrix, strokes = true): Box | null {
    const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    this._addBounds(m, box, strokes);
    return box[0] > box[2] ? null : box;
  }

  private _boundsIn(target: DisplayObject | null | undefined, strokes: boolean): Rectangle {
    const m = this._matrixTo(target ?? this);
    const b = this._boxWith(m, strokes);
    return b ? new Rectangle(b[0], b[1], b[2] - b[0], b[3] - b[1]) : new Rectangle(m.tx, m.ty, 0, 0);
  }

  getBounds(targetCoordinateSpace: DisplayObject | null): Rectangle {
    return this._boundsIn(targetCoordinateSpace, true);
  }
  getRect(targetCoordinateSpace: DisplayObject | null): Rectangle {
    return this._boundsIn(targetCoordinateSpace, false);
  }

  private _globalBox(): Box | null {
    return this._boxWith(this._concatenatedMatrix());
  }

  hitTestObject(obj: DisplayObject): boolean {
    const a = this._globalBox();
    const b = obj._globalBox();
    return !!a && !!b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  }

  /** x e y em coordenadas do palco. */
  hitTestPoint(x: number, y: number, shapeFlag = false): boolean {
    if (!shapeFlag) {
      const b = this._globalBox();
      return !!b && x >= b[0] && x < b[2] && y >= b[1] && y < b[3];
    }
    const p = this._parent ? this._parent.globalToLocal(new Point(x, y)) : new Point(x, y);
    return this._hitTestShape(p.x, p.y, x, y, false);
  }

  /** @internal Ponto do espaço do pai → espaço do conteúdo; null se recortado por scrollRect/mask. */
  _toContent(px: number, py: number, gx: number, gy: number): Point | null {
    const p = _invert(this._localMatrix()).transformPoint(new Point(px, py));
    const r = this._scrollRect;
    if (r && (p.x < r.x || p.y < r.y || p.x >= r.x + r.width || p.y >= r.y + r.height)) return null;
    const mask = this._mask;
    if (mask) {
      const g = new Point(gx, gy);
      const q = mask._parent ? mask._parent.globalToLocal(g) : g;
      if (!mask._hitTestShape(q.x, q.y, gx, gy, false)) return null;
    }
    return p;
  }

  /** @internal Teste pela forma da subárvore; (px,py) no espaço do pai, (gx,gy) no do palco. */
  _hitTestShape(px: number, py: number, gx: number, gy: number, visibleOnly: boolean): boolean {
    if (visibleOnly && (!this.visible || this._maskOwner)) return false;
    const p = this._toContent(px, py, gx, gy);
    if (!p) return false;
    if (this._hitTestSelf(p.x, p.y)) return true;
    return this._displayChildren().some((c) => c._hitTestShape(p.x, p.y, gx, gy, visibleOnly));
  }

  // ----- render -----

  /**
   * @internal Desenha este objeto e os descendentes. Com `applyTransform` false ignora
   * matriz, alpha, mask e visibilidade do próprio objeto (como BitmapData.draw).
   */
  _renderTree(ctx: CanvasRenderingContext2D, parentAlpha = 1, applyTransform = true): void {
    if (applyTransform && (!this.visible || this._maskOwner)) return;
    const alpha = applyTransform ? parentAlpha * Math.max(0, Math.min(1, this.alpha)) : parentAlpha;
    ctx.save();
    if (applyTransform) {
      if (this._mask) this._clipMask(ctx, this._mask);
      const m = this._getMatrix();
      ctx.transform(m.a, m.b, m.c, m.d, m.tx, m.ty);
      const r = this._scrollRect;
      if (r) {
        ctx.beginPath();
        ctx.rect(0, 0, r.width, r.height);
        ctx.clip();
        ctx.translate(-r.x, -r.y);
      }
      const op = COMPOSITE[this.blendMode];
      if (op) ctx.globalCompositeOperation = op;
    }
    const draw = (target: CanvasRenderingContext2D): void => {
      target.globalAlpha = alpha;
      this._renderSelf(target);
      for (const c of this._displayChildren()) c._renderTree(target, alpha);
    };
    const color = applyTransform ? this._colorTransform : null;
    if (!color || !changesColor(color) || !drawColored(ctx, color, this._contentBounds(), draw)) draw(ctx);
    ctx.restore();
  }

  /** Área desenhada por este objeto e os filhos, no espaço do próprio conteúdo. */
  private _contentBounds(): Rectangle {
    const b = this._boxWith(new Matrix());
    return b ? new Rectangle(b[0], b[1], b[2] - b[0], b[3] - b[1]) : new Rectangle(0, 0, 0, 0);
  }

  /** Recorta pela forma da máscara; o contexto está no espaço do pai deste objeto. */
  private _clipMask(ctx: CanvasRenderingContext2D, mask: DisplayObject): void {
    const toParent = mask._concatenatedMatrix();
    if (this._parent) toParent.concat(_invert(this._parent._concatenatedMatrix()));
    ctx.beginPath();
    const walk = (o: DisplayObject, m: Matrix) => {
      ctx.save();
      ctx.transform(m.a, m.b, m.c, m.d, m.tx, m.ty);
      o._tracePath(ctx);
      ctx.restore();
      for (const c of o._displayChildren()) {
        const cm = c._localMatrix();
        cm.concat(m);
        walk(c, cm);
      }
    };
    walk(mask, toParent);
    ctx.clip();
  }

  // ----- broadcast -----

  override addEventListener(...args: Parameters<EventDispatcher["addEventListener"]>): void {
    super.addEventListener(...args);
    if (BROADCAST.includes(args[0])) DisplayObject._broadcast.add(this);
  }

  override removeEventListener(...args: Parameters<EventDispatcher["removeEventListener"]>): void {
    super.removeEventListener(...args);
    if (BROADCAST.includes(args[0]) && !BROADCAST.some((t) => this.hasEventListener(t))) {
      DisplayObject._broadcast.delete(this);
    }
  }
}
