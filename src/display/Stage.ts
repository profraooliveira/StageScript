import { Event } from "../events/Event";
import { FocusEvent } from "../events/FocusEvent";
import { KeyboardEvent } from "../events/KeyboardEvent";
import { MouseEvent } from "../events/MouseEvent";
import { Point } from "../geom/Point";
import type { Rectangle } from "../geom/Rectangle";
import { Mouse } from "../ui/Mouse";
import { DisplayObject } from "./DisplayObject";
import { DisplayObjectContainer } from "./DisplayObjectContainer";
import { Graphics, _rgba } from "./Graphics";
import { InteractiveObject } from "./InteractiveObject";
import { SimpleButton } from "./SimpleButton";
import { Sprite } from "./Sprite";
import { Stage3D } from "./Stage3D";

export interface StageOptions {
  frameRate?: number;
  width?: number;
  height?: number;
  backgroundColor?: number;
}

export interface InjectMouseExtra {
  delta?: number;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  /** Instante em ms (para o duplo clique). */
  time?: number;
}

export interface InjectKeyExtra {
  charCode?: number;
  keyLocation?: number;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

const DOUBLE_CLICK_MS = 500;
const SPECIAL_CHARS: Record<string, number> = { Backspace: 8, Tab: 9, Enter: 13, Escape: 27, Delete: 127 };

const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** InteractiveObject = alvo; null = área sólida sem alvo (Shape, Bitmap); undefined = nada. */
type Hit = InteractiveObject | null | undefined;

function ancestors(o: DisplayObject | null): DisplayObject[] {
  const out: DisplayObject[] = [];
  for (; o; o = o.parent) out.push(o);
  return out;
}

/** px,py no espaço do pai de `o`; gx,gy no do palco. */
function findTarget(o: DisplayObject, px: number, py: number, gx: number, gy: number): Hit {
  if (!o.visible || o._maskOwner) return undefined;
  const p = o._toContent(px, py, gx, gy);
  if (!p) return undefined;

  if (o instanceof SimpleButton) {
    const hit = o.hitTestState?._hitTestShape(p.x, p.y, gx, gy, false);
    return hit && o.mouseEnabled ? o : undefined;
  }
  if (!(o instanceof InteractiveObject)) {
    const hit = o._hitTestSelf(p.x, p.y) || o._displayChildren().some((c) => c._hitTestShape(p.x, p.y, gx, gy, true));
    return hit ? null : undefined;
  }

  const hitArea = o instanceof Sprite ? o.hitArea : null;
  const ownHit = (): boolean => {
    if (!hitArea) return o._hitTestSelf(p.x, p.y);
    // o hitArea vale mesmo invisível; sua posição vem do próprio pai dele
    const g = new Point(gx, gy);
    const q = hitArea.parent ? hitArea.parent.globalToLocal(g) : p;
    return hitArea._hitTestShape(q.x, q.y, gx, gy, false);
  };

  if (o instanceof DisplayObjectContainer) {
    const children = o._displayChildren();
    if (!o.mouseChildren) {
      const hit = ownHit() || children.some((c) => c !== hitArea && c._hitTestShape(p.x, p.y, gx, gy, true));
      return hit && o.mouseEnabled ? o : undefined;
    }
    for (let i = children.length - 1; i >= 0; i--) {
      const hit = findTarget(children[i]!, p.x, p.y, gx, gy);
      if (hit) return hit;
      // forma não interativa: o clique é do container, se ele aceitar mouse
      if (hit === null && o.mouseEnabled && !hitArea) return o;
    }
  }
  return o.mouseEnabled && ownHit() ? o : undefined;
}

export class Stage extends DisplayObjectContainer {
  /** @internal Stages com o laço ligado; o primeiro entrega o broadcast a objetos fora do palco. */
  static readonly _running = new Set<Stage>();

  /** @internal */ readonly _canvas: HTMLCanvasElement | null;
  /** @internal */ _transparentBackground = false;
  /** @internal */ _mouseX = 0;
  /** @internal */ _mouseY = 0;

  color: number;
  quality = "high";
  stageFocusRect = true;

  private _frameRate: number;
  private _authoredWidth: number;
  private _authoredHeight: number;
  private _viewportWidth: number;
  private _viewportHeight: number;
  private _viewScaleX = 1;
  private _viewScaleY = 1;
  private _offsetX = 0;
  private _offsetY = 0;
  private _align = "";
  private _scaleMode = "showAll";
  private _displayState = "normal";
  private _stage3Ds: Stage3D[] | null = null;
  private _invalidated = false;

  private _timer: number | ReturnType<typeof setTimeout> | null = null;
  private _isRunning = false;
  private _lastFrame = 0;

  private _focus: InteractiveObject | null = null;
  private _over: InteractiveObject | null = null;
  private _pressed: InteractiveObject | null = null;
  private _buttonDown = false;
  private _lastClick: { target: InteractiveObject; time: number } | null = null;
  private _drag: { target: Sprite; dx: number; dy: number; bounds: Rectangle | null } | null = null;
  private _cleanup: (() => void)[] = [];

  constructor(canvas?: HTMLCanvasElement, options: StageOptions = {}) {
    super();
    this.name = null as unknown as string;
    this._canvas = canvas ?? null;
    this._stage = this;
    this.color = options.backgroundColor ?? 0xffffff;
    this._frameRate = 24;
    this.frameRate = options.frameRate ?? 24;
    this._authoredWidth = options.width ?? (canvas?.width || 550);
    this._authoredHeight = options.height ?? (canvas?.height || 400);
    this._viewportWidth = this._authoredWidth;
    this._viewportHeight = this._authoredHeight;
    if (canvas) {
      this._initCanvas(canvas);
      this._updateViewport(false);
      this._attachInput(canvas);
    }
  }

  // ----- propriedades -----

  get frameRate(): number {
    return this._frameRate;
  }
  set frameRate(v: number) {
    if (!Number.isNaN(v)) this._frameRate = Math.max(0.01, Math.min(1000, v));
  }

  get stageWidth(): number {
    return this._scaleMode === "noScale" ? this._viewportWidth : this._authoredWidth;
  }
  get stageHeight(): number {
    return this._scaleMode === "noScale" ? this._viewportHeight : this._authoredHeight;
  }

  get align(): string {
    return this._align;
  }
  set align(v: string) {
    this._align = v;
    this._updateViewport(true);
  }

  get scaleMode(): string {
    return this._scaleMode;
  }
  set scaleMode(v: string) {
    const w = this.stageWidth;
    const h = this.stageHeight;
    this._scaleMode = v;
    this._updateViewport(false);
    if (v === "noScale" && (w !== this.stageWidth || h !== this.stageHeight)) {
      this.dispatchEvent(new Event(Event.RESIZE));
    }
  }

  get focus(): InteractiveObject | null {
    return this._focus && this._focus.stage === this ? this._focus : null;
  }
  set focus(value: InteractiveObject | null) {
    const old = this.focus;
    if (old === value) return;
    this._focus = value;
    old?.dispatchEvent(new FocusEvent(FocusEvent.FOCUS_OUT, true, false, value));
    value?.dispatchEvent(new FocusEvent(FocusEvent.FOCUS_IN, true, false, old));
  }

  get displayState(): string {
    return this._displayState;
  }
  /** O navegador só concede tela cheia durante um clique ou tecla. */
  set displayState(v: string) {
    const canvas = this._canvas;
    const full = v !== "normal";
    if (!canvas || typeof document === "undefined") {
      this._setDisplayState(v);
      return;
    }
    if (full) {
      const parent = canvas.parentElement;
      const element = parent && parent !== document.body ? parent : document.documentElement;
      this._requestedState = v;
      element.requestFullscreen?.().catch(() => {});
    } else if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  }
  private _requestedState = "fullScreen";

  private _setDisplayState(v: string): void {
    if (v === this._displayState) return;
    this._displayState = v;
    this.dispatchEvent(new Event(Event.FULLSCREEN));
  }

  get fullScreenWidth(): number {
    return typeof screen !== "undefined" ? screen.width : this._viewportWidth;
  }
  get fullScreenHeight(): number {
    return typeof screen !== "undefined" ? screen.height : this._viewportHeight;
  }

  get stage3Ds(): Stage3D[] {
    return (this._stage3Ds ??= [0, 1, 2, 3].map(() => new Stage3D(this)));
  }

  /** Pede um evento RENDER antes do próximo desenho. */
  invalidate(): void {
    this._invalidated = true;
  }

  // ----- quadro e laço -----

  /** @internal Executa um quadro. */
  _tick(): void {
    const advance = (o: DisplayObject) => {
      try {
        o._advanceFrame(); // roda os scripts de quadro
      } catch (error) {
        console.error(error);
      }
      for (const c of o._displayChildren().slice()) advance(c);
    };
    advance(this);
    this._broadcastEvent(Event.ENTER_FRAME);
    this._broadcastEvent(Event.EXIT_FRAME);
    if (this._invalidated) {
      this._invalidated = false;
      this._broadcastEvent(Event.RENDER);
    }
    this._render();
  }

  private _broadcastEvent(type: string): void {
    const orphans = Stage._running.size === 0 || Stage._running.values().next().value === this;
    for (const o of [...DisplayObject._broadcast]) {
      if ((o.stage === this || (o.stage === null && orphans)) && o.hasEventListener(type)) {
        o.dispatchEvent(new Event(type));
      }
    }
  }

  /** @internal */
  _start(): void {
    if (this._isRunning) return;
    this._isRunning = true;
    Stage._running.add(this);
    this._lastFrame = now();
    this._schedule();
  }

  /** @internal */
  _stop(): void {
    this._isRunning = false;
    Stage._running.delete(this);
    if (this._timer === null) return;
    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(this._timer as number);
    else clearTimeout(this._timer);
    this._timer = null;
  }

  /** @internal Para o laço e solta os listeners do DOM. */
  _dispose(): void {
    this._stop();
    for (const off of this._cleanup.splice(0)) off();
  }

  private _schedule(): void {
    if (typeof requestAnimationFrame === "function") {
      this._timer = requestAnimationFrame((t) => this._loop(t));
    } else {
      this._timer = setTimeout(() => this._loop(now()), 1000 / this._frameRate);
    }
  }

  private _loop(time: number): void {
    if (!this._isRunning) return;
    this._schedule(); // antes do quadro: um erro num listener não derruba o laço
    const interval = 1000 / this._frameRate;
    const elapsed = time - this._lastFrame;
    if (elapsed < interval - 2) return;
    this._lastFrame = elapsed >= 2 * interval ? time : this._lastFrame + interval;
    this._tick();
  }

  // ----- render -----

  /** @internal Desenha o palco no contexto dado (padrão: o do canvas). */
  _render(ctx: CanvasRenderingContext2D | null | undefined = this._canvas?.getContext("2d")): void {
    if (!ctx) return;
    this._updateViewport(true);
    const canvas = this._canvas;
    const dpr = canvas && typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const width = canvas ? canvas.width : this._viewportWidth;
    const height = canvas ? canvas.height : this._viewportHeight;
    Graphics._pixelRatio = dpr;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this._transparentBackground) {
      ctx.clearRect(0, 0, width, height);
    } else {
      ctx.fillStyle = _rgba(this.color, 1);
      ctx.fillRect(0, 0, width, height);
    }
    ctx.setTransform(
      this._viewScaleX * dpr,
      0,
      0,
      this._viewScaleY * dpr,
      this._offsetX * dpr,
      this._offsetY * dpr,
    );
    this._renderTree(ctx, 1, false);
    ctx.restore();
  }

  private _initCanvas(canvas: HTMLCanvasElement): void {
    const style = canvas.style;
    if (!style) return;
    // sem tamanho definido por CSS, fixa o tamanho lógico antes de mexer no backing store
    if (!style.width && (!canvas.clientWidth || canvas.clientWidth === canvas.width)) {
      style.width = `${this._authoredWidth}px`;
    }
    if (!style.height && (!canvas.clientHeight || canvas.clientHeight === canvas.height)) {
      style.height = `${this._authoredHeight}px`;
    }
    style.touchAction = "none";
    style.outline = "none";
  }

  private _updateViewport(notify: boolean): void {
    const canvas = this._canvas;
    const oldW = this.stageWidth;
    const oldH = this.stageHeight;
    const vw = canvas?.clientWidth || this._authoredWidth;
    const vh = canvas?.clientHeight || this._authoredHeight;
    this._viewportWidth = vw;
    this._viewportHeight = vh;

    let sx = vw / this._authoredWidth;
    let sy = vh / this._authoredHeight;
    if (this._scaleMode === "noScale") sx = sy = 1;
    else if (this._scaleMode === "showAll") sx = sy = Math.min(sx, sy);
    else if (this._scaleMode === "noBorder") sx = sy = Math.max(sx, sy);
    this._viewScaleX = sx;
    this._viewScaleY = sy;
    const ax = this._align.includes("L") ? 0 : this._align.includes("R") ? 1 : 0.5;
    const ay = this._align.includes("T") ? 0 : this._align.includes("B") ? 1 : 0.5;
    this._offsetX = (vw - this._authoredWidth * sx) * ax;
    this._offsetY = (vh - this._authoredHeight * sy) * ay;

    if (canvas) {
      const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
      const w = Math.round(vw * dpr);
      const h = Math.round(vh * dpr);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    }
    if (notify && (oldW !== this.stageWidth || oldH !== this.stageHeight)) {
      this.dispatchEvent(new Event(Event.RESIZE));
    }
  }

  // ----- arrasto -----

  /** @internal */
  _startDrag(target: Sprite, lockCenter: boolean, bounds: Rectangle | null): void {
    this._stopDrag();
    const mouse = this._toParentOf(target);
    this._drag = {
      target,
      dx: lockCenter ? 0 : target.x - mouse.x,
      dy: lockCenter ? 0 : target.y - mouse.y,
      bounds: bounds?.clone() ?? null,
    };
    target._dragStage = this;
    this._updateDrag();
  }

  /** @internal */
  _stopDrag(): void {
    if (this._drag) this._drag.target._dragStage = null;
    this._drag = null;
  }

  private _toParentOf(o: DisplayObject): Point {
    const p = new Point(this._mouseX, this._mouseY);
    return o.parent ? o.parent.globalToLocal(p) : p;
  }

  private _updateDrag(): void {
    const drag = this._drag;
    if (!drag) return;
    const p = this._toParentOf(drag.target);
    let x = p.x + drag.dx;
    let y = p.y + drag.dy;
    const b = drag.bounds;
    if (b) {
      x = Math.max(b.x, Math.min(b.x + b.width, x));
      y = Math.max(b.y, Math.min(b.y + b.height, y));
    }
    drag.target.x = x;
    drag.target.y = y;
    const under = this.getObjectsUnderPoint(new Point(this._mouseX, this._mouseY)).filter(
      (o) => !drag.target.contains(o),
    );
    drag.target._dropTarget = under[under.length - 1] ?? null;
  }

  // ----- entrada -----

  private _targetAt(x: number, y: number): InteractiveObject {
    return findTarget(this, x, y, x, y) || this;
  }

  private _mouseEvent(
    type: string,
    target: InteractiveObject,
    extra: InjectMouseExtra,
    bubbles = true,
    related: InteractiveObject | null = null,
  ): void {
    const local = target.globalToLocal(new Point(this._mouseX, this._mouseY));
    const e = new MouseEvent(
      type,
      bubbles,
      false,
      local.x,
      local.y,
      related,
      extra.ctrlKey ?? false,
      extra.altKey ?? false,
      extra.shiftKey ?? false,
      this._buttonDown,
      extra.delta ?? 0,
    );
    e.stageX = this._mouseX;
    e.stageY = this._mouseY;
    target.dispatchEvent(e);
  }

  private _setOver(target: InteractiveObject | null, extra: InjectMouseExtra): void {
    const old = this._over;
    if (old !== target) {
      this._over = target;
      const oldChain = ancestors(old) as InteractiveObject[];
      const newChain = ancestors(target) as InteractiveObject[];
      if (old) {
        if (old instanceof SimpleButton) old._mouseState = "up";
        this._mouseEvent(MouseEvent.MOUSE_OUT, old, extra, true, target);
        for (const o of oldChain) {
          if (!newChain.includes(o)) this._mouseEvent(MouseEvent.ROLL_OUT, o, extra, false, target);
        }
      }
      if (target) {
        for (const o of newChain.slice().reverse()) {
          if (!oldChain.includes(o)) this._mouseEvent(MouseEvent.ROLL_OVER, o, extra, false, old);
        }
        this._mouseEvent(MouseEvent.MOUSE_OVER, target, extra, true, old);
      }
    }
    if (target instanceof SimpleButton) {
      target._mouseState = !this._buttonDown ? "over" : this._pressed === target ? "down" : "up";
    }
  }

  private _updateCursor(): void {
    const style = this._canvas?.style;
    if (!style) return;
    const forced = Mouse._cssOverride;
    const own = ancestors(this._over).map((o) => (o as InteractiveObject)._cursor()).find((c) => c);
    style.cursor = forced === "none" ? forced : (own ?? forced ?? "");
  }

  /**
   * @internal Entrada de mouse em coordenadas do palco. MOUSE_DOWN, MOUSE_UP e MOUSE_MOVE
   * derivam over/out/click; os demais tipos são despachados como estão.
   */
  _injectMouse(type: string, stageX: number, stageY: number, extra: InjectMouseExtra = {}): void {
    this._mouseX = stageX;
    this._mouseY = stageY;
    if (type === MouseEvent.MOUSE_MOVE) this._updateDrag();
    let target = this._targetAt(stageX, stageY);

    if (type === MouseEvent.MOUSE_DOWN) this._buttonDown = true;
    if (type === MouseEvent.MOUSE_UP) this._buttonDown = false;
    if (type === MouseEvent.MOUSE_DOWN) this._pressed = target;
    this._setOver(target, extra);

    if (type === MouseEvent.MOUSE_DOWN) {
      this.focus = target === this ? null : target;
      this._mouseEvent(type, target, extra);
    } else if (type === MouseEvent.MOUSE_UP) {
      const pressed = this._pressed;
      this._pressed = null;
      this._mouseEvent(type, target, extra);
      if (pressed === target) this._click(target, extra);
      else if (pressed && pressed.stage === this) {
        this._mouseEvent(MouseEvent.RELEASE_OUTSIDE, pressed, extra);
      }
    } else {
      this._mouseEvent(type, target, extra);
    }
    // um listener pode ter movido ou removido objetos
    target = this._targetAt(this._mouseX, this._mouseY);
    this._setOver(target, extra);
    this._updateCursor();
  }

  private _click(target: InteractiveObject, extra: InjectMouseExtra): void {
    const time = extra.time ?? now();
    const last = this._lastClick;
    if (target.doubleClickEnabled && last?.target === target && time - last.time <= DOUBLE_CLICK_MS) {
      this._lastClick = null;
      this._mouseEvent(MouseEvent.DOUBLE_CLICK, target, extra);
    } else {
      this._lastClick = { target, time };
      this._mouseEvent(MouseEvent.CLICK, target, extra);
    }
  }

  /** @internal O ponteiro saiu do palco. */
  _injectMouseLeave(): void {
    this._setOver(null, {});
    this._updateCursor();
    this.dispatchEvent(new Event(Event.MOUSE_LEAVE));
  }

  /** @internal */
  _injectKey(type: string, keyCode: number, extra: InjectKeyExtra = {}): void {
    (this.focus ?? this).dispatchEvent(
      new KeyboardEvent(
        type,
        true,
        false,
        extra.charCode ?? 0,
        keyCode,
        extra.keyLocation ?? 0,
        extra.ctrlKey ?? false,
        extra.altKey ?? false,
        extra.shiftKey ?? false,
      ),
    );
  }

  private _listen(target: EventTarget, type: string, fn: (e: any) => void, options?: AddEventListenerOptions): void {
    target.addEventListener(type, fn, options);
    this._cleanup.push(() => target.removeEventListener(type, fn, options));
  }

  private _attachInput(canvas: HTMLCanvasElement): void {
    if (typeof canvas.addEventListener !== "function") return;
    if (!canvas.hasAttribute?.("tabindex")) canvas.setAttribute?.("tabindex", "0");

    const pointer = (type: string, e: PointerEvent | WheelEvent, delta = 0) => {
      const rect = canvas.getBoundingClientRect();
      const cx = ((e.clientX - rect.left) * this._viewportWidth) / (rect.width || this._viewportWidth);
      const cy = ((e.clientY - rect.top) * this._viewportHeight) / (rect.height || this._viewportHeight);
      this._injectMouse(
        type,
        (cx - this._offsetX) / this._viewScaleX,
        (cy - this._offsetY) / this._viewScaleY,
        { delta, ctrlKey: e.ctrlKey || e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey },
      );
    };

    // dedos na tela: com dois, o arrasto vira pinça e chega como MOUSE_WHEEL; o mouse do AS3 é um só
    const touches = new Map<number, { x: number; y: number }>();
    let pinch = 0; // distância de referência entre os dois dedos; 0 = fora da pinça
    let pinched = false; // até todos os dedos saírem, nada vira arrasto nem clique
    const spread = (): number => {
      const [a, b] = [...touches.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const release = (e: PointerEvent): boolean => {
      if (!touches.delete(e.pointerId) || !pinched) return false;
      pinch = spread();
      pinched = touches.size > 0;
      return true;
    };

    this._listen(canvas, "pointerdown", (e: PointerEvent) => {
      if (e.button !== 0) return;
      canvas.focus?.({ preventScroll: true });
      canvas.setPointerCapture?.(e.pointerId);
      if (e.pointerType === "touch") {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size > 1) {
          // solta o arrasto do primeiro dedo fora do palco, para não contar como clique
          if (!pinched) this._injectMouse(MouseEvent.MOUSE_UP, -1e6, -1e6);
          pinched = true;
          pinch = spread();
          return;
        }
      }
      pointer(MouseEvent.MOUSE_DOWN, e);
    });
    this._listen(canvas, "pointerup", (e: PointerEvent) => {
      if (e.button !== 0 || release(e)) return;
      pointer(MouseEvent.MOUSE_UP, e);
      if (e.pointerType === "touch") this._injectMouseLeave();
    });
    this._listen(canvas, "pointercancel", (e: PointerEvent) => void release(e));
    this._listen(canvas, "pointermove", (e: PointerEvent) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!pinched) return pointer(MouseEvent.MOUSE_MOVE, e);
      const now = spread();
      if (!pinch || !now || Math.abs(now / pinch - 1) < 0.08) return;
      pointer(MouseEvent.MOUSE_WHEEL, e, now > pinch ? 3 : -3);
      pinch = now;
    });
    this._listen(canvas, "pointerleave", (e: PointerEvent) => {
      if (e.pointerType !== "touch") this._injectMouseLeave();
    });
    this._listen(canvas, "wheel", (e: WheelEvent) => {
      // AS3: delta positivo = roda para cima, cerca de 3 linhas por passo
      const delta = -Math.sign(e.deltaY) * 3;
      if (this._over && ancestors(this._over).some((o) => o.hasEventListener(MouseEvent.MOUSE_WHEEL))) {
        e.preventDefault();
      }
      pointer(MouseEvent.MOUSE_WHEEL, e, delta);
    }, { passive: false });

    if (typeof window === "undefined") return;
    const key = (type: string) => (e: globalThis.KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName ?? ""));
      // campos de formulário da página ficam com as teclas; os do próprio palco não
      if (typing && !canvas.parentElement?.contains(el)) return;
      if (el === canvas && (e.keyCode === 32 || (e.keyCode >= 33 && e.keyCode <= 40))) e.preventDefault();
      this._injectKey(type, e.keyCode, {
        charCode: e.key.length === 1 ? e.key.charCodeAt(0) : (SPECIAL_CHARS[e.key] ?? 0),
        keyLocation: e.location,
        ctrlKey: e.ctrlKey || e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
      });
    };
    this._listen(window, "keydown", key(KeyboardEvent.KEY_DOWN));
    this._listen(window, "keyup", key(KeyboardEvent.KEY_UP));
    this._listen(window, "resize", () => this._updateViewport(true));
    if (typeof document !== "undefined") {
      const style = canvas.style;
      let saved: [string, string] | null = null;
      this._listen(document, "fullscreenchange", () => {
        const element = document.fullscreenElement;
        const full = !!element && element.contains(canvas);
        if (full && !saved) {
          saved = [style.width, style.height];
          style.width = "100vw";
          style.height = "100vh";
        } else if (!full && saved) {
          [style.width, style.height] = saved;
          saved = null;
        }
        this._updateViewport(true);
        this._setDisplayState(full ? this._requestedState : "normal");
      });
    }
  }
}
