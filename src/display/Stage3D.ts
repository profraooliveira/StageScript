import { Context3D } from "../display3D/Context3D";
import { Context3DProfile } from "../display3D/Context3DProfile";
import { Context3DRenderMode } from "../display3D/Context3DRenderMode";
import { ErrorEvent } from "../events/ErrorEvent";
import { Event } from "../events/Event";
import { EventDispatcher } from "../events/EventDispatcher";
import type { Stage } from "./Stage";

export class Stage3D extends EventDispatcher {
  private _x = 0;
  private _y = 0;
  private _visible = true;
  private _context3D: Context3D | null = null;
  private _glCanvas: HTMLCanvasElement | null = null;
  private _size: { width: number; height: number } | null = null;

  /** @internal Criado pelo Stage (`stage.stage3Ds`). */
  constructor(private readonly _owner: Stage) {
    super();
  }

  get context3D(): Context3D | null {
    return this._context3D;
  }

  get x(): number {
    return this._x;
  }
  set x(value: number) {
    this._x = value;
    this._layout();
  }

  get y(): number {
    return this._y;
  }
  set y(value: number) {
    this._y = value;
    this._layout();
  }

  get visible(): boolean {
    return this._visible;
  }
  set visible(value: boolean) {
    this._visible = value;
    this._layout();
  }

  requestContext3D(renderMode: string = Context3DRenderMode.AUTO, profile: string = Context3DProfile.BASELINE): void {
    if (renderMode !== Context3DRenderMode.AUTO && renderMode !== Context3DRenderMode.SOFTWARE) {
      throw new Error(`renderMode inválido: ${renderMode}`);
    }
    if (!(Object.values(Context3DProfile) as string[]).includes(profile)) {
      throw new Error(`profile inválido: ${profile}`);
    }
    if (!this._context3D && !this._create()) {
      this._later(() =>
        this.dispatchEvent(new ErrorEvent(ErrorEvent.ERROR, false, false, "Stage3D: WebGL indisponível")),
      );
      return;
    }
    this._announce();
  }

  requestContext3DMatchingProfiles(profiles: ArrayLike<string>): void {
    this.requestContext3D(Context3DRenderMode.AUTO, profiles[profiles.length - 1]);
  }

  private _create(): boolean {
    const main = this._owner._canvas;
    if (!main || typeof document === "undefined") return false;
    const canvas = document.createElement("canvas");
    canvas.width = main.width;
    canvas.height = main.height;
    const gl = canvas.getContext("webgl", { alpha: false, antialias: true, depth: true, stencil: true });
    if (!gl) return false;
    this._glCanvas = canvas;
    this._insert(canvas, main);
    this._owner._transparentBackground = true;

    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this._context3D = null;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this._attach(gl);
      this._announce();
    });
    this._attach(gl);
    this._layout();
    return true;
  }

  private _attach(gl: WebGLRenderingContext): void {
    const context = new Context3D(gl);
    context._onConfigure = (width, height) => {
      this._size = { width, height };
      this._layout();
    };
    context._onPresent = () => this._layout();
    context._onDispose = (recreate) => {
      this._context3D = null;
      if (recreate) {
        this._attach(gl);
        this._announce();
      }
    };
    this._context3D = context;
  }

  /** Canvas WebGL atrás do 2D; entre os Stage3D, o índice maior fica por cima. */
  private _insert(canvas: HTMLCanvasElement, main: HTMLCanvasElement): void {
    const index = this._owner.stage3Ds.indexOf(this);
    canvas.dataset.stage3d = String(index);
    // um palco fixo na janela (pageMode) não rola com a página: o GL acompanha
    canvas.style.position = main.style.position === "fixed" ? "fixed" : "absolute";
    canvas.style.pointerEvents = "none";
    // sem posição, o canvas 2D seria pintado abaixo dos elementos absolutos
    if (!main.style.position || main.style.position === "static") main.style.position = "relative";
    let before: Element = main;
    while (before.previousElementSibling) {
      const other = (before.previousElementSibling as HTMLElement).dataset?.stage3d;
      if (other === undefined || Number(other) < index) break;
      before = before.previousElementSibling;
    }
    main.parentNode?.insertBefore(canvas, before);
  }

  private _layout(): void {
    const canvas = this._glCanvas;
    const main = this._owner._canvas;
    if (!canvas || !main) return;
    const scaleX = main.clientWidth && this._owner.stageWidth ? main.clientWidth / this._owner.stageWidth : 1;
    const scaleY = main.clientHeight && this._owner.stageHeight ? main.clientHeight / this._owner.stageHeight : 1;
    const width = this._size ? this._size.width * scaleX : main.clientWidth || main.width;
    const height = this._size ? this._size.height * scaleY : main.clientHeight || main.height;
    const style = canvas.style;
    style.left = `${main.offsetLeft + main.clientLeft + this._x * scaleX}px`;
    style.top = `${main.offsetTop + main.clientTop + this._y * scaleY}px`;
    style.width = `${width}px`;
    style.height = `${height}px`;
    style.display = this._visible ? "" : "none";
  }

  private _announce(): void {
    this._later(() => {
      if (this._context3D) this.dispatchEvent(new Event(Event.CONTEXT3D_CREATE));
    });
  }

  private _later(fn: () => void): void {
    setTimeout(fn, 0);
  }
}
