import type { Context3D } from "../display3D/Context3D";
import { Sprite } from "../display/Sprite";
import type { Stage } from "../display/Stage";
import type { Stage3D } from "../display/Stage3D";
import { Event } from "../events/Event";
import { MouseEvent } from "../events/MouseEvent";
import { Point } from "../geom/Point";
import { Camera3D } from "./Camera3D";
import type { Mesh } from "./Mesh";
import { MouseEvent3D } from "./MouseEvent3D";
import type { Object3D } from "./Object3D";
import type { PickResult } from "./PickResult";
import { Raycaster } from "./Raycaster";
import { Renderer } from "./Renderer";
import { Scene3D } from "./Scene3D";

/** pixels que o ponteiro pode andar entre apertar e soltar para ainda ser um clique */
const CLICK_SLOP = 5;

const hasHoverListener = (node: Object3D): boolean =>
  node.hasEventListener(MouseEvent3D.MOUSE_OVER) ||
  node.hasEventListener(MouseEvent3D.MOUSE_OUT) ||
  node._children.some(hasHoverListener);

/**
 * Janela 3D do palco, desenhada no `stage.stage3Ds[0]` (atrás da lista de exibição 2D) a cada
 * ENTER_FRAME. `width`/`height` em 0 acompanham o tamanho do palco.
 */
export class View3D extends Sprite {
  backgroundColor = 0x202830;
  antiAlias = 4;
  private _width = 0;
  private _height = 0;
  private _renderer = new Renderer();
  private _stage3D: Stage3D | null = null;
  private _context: Context3D | null = null;
  private _configured = "";
  private _listening: Stage | null = null;
  private _down: { x: number; y: number; mesh: Mesh | null } | null = null;
  private _over: Mesh | null = null;

  constructor(
    public scene: Scene3D = new Scene3D(),
    public camera: Camera3D = new Camera3D(),
  ) {
    super();
    this.addEventListener(Event.ADDED_TO_STAGE, this._attach);
    this.addEventListener(Event.REMOVED_FROM_STAGE, this._detach);
  }

  override get width(): number { return this._width || this.stage?.stageWidth || 0; }
  override set width(value: number) { this._width = value; }
  override get height(): number { return this._height || this.stage?.stageHeight || 0; }
  override set height(value: number) { this._height = value; }

  /** Desenha um quadro. Chamado sozinho a cada ENTER_FRAME. */
  render(): void {
    const context = this._stage3D?.context3D;
    if (!context || !this._stage3D) return;
    const width = Math.max(32, Math.round(this.width));
    const height = Math.max(32, Math.round(this.height));
    const origin = this.localToGlobal(new Point(0, 0));
    if (this._stage3D.x !== origin.x) this._stage3D.x = origin.x;
    if (this._stage3D.y !== origin.y) this._stage3D.y = origin.y;
    const key = `${width}x${height}`;
    if (context !== this._context || key !== this._configured) {
      context.configureBackBuffer(width, height, this.antiAlias, true, true);
      this._context = context;
      this._configured = key;
    }
    this._renderer.render(context, this.scene, this.camera, width / height, this.backgroundColor);
  }

  /** Malha sob um ponto do palco, ou null. */
  pick(stageX: number, stageY: number): Mesh | null {
    return this.pickHit(stageX, stageY)?.mesh ?? null;
  }

  /** Como `pick`, com distância e ponto atingido. */
  pickHit(stageX: number, stageY: number): PickResult | null {
    const local = this.globalToLocal(new Point(stageX, stageY));
    const width = this.width;
    const height = this.height;
    if (!width || !height || local.x < 0 || local.y < 0 || local.x > width || local.y > height) return null;
    const { origin, direction } = this.camera.getRay((local.x / width) * 2 - 1, 1 - (local.y / height) * 2, width / height);
    return Raycaster.cast(this.scene, origin, direction);
  }

  private _attach = (): void => {
    const stage = this.stage!;
    this._listening = stage;
    this._stage3D = stage.stage3Ds[0]!;
    this._stage3D.requestContext3D();
    this.addEventListener(Event.ENTER_FRAME, this._frame);
    stage.addEventListener(MouseEvent.MOUSE_DOWN, this._mouseDown);
    stage.addEventListener(MouseEvent.MOUSE_MOVE, this._mouseMove);
    stage.addEventListener(MouseEvent.MOUSE_UP, this._mouseUp);
  };

  private _detach = (): void => {
    this.removeEventListener(Event.ENTER_FRAME, this._frame);
    const stage = this._listening;
    stage?.removeEventListener(MouseEvent.MOUSE_DOWN, this._mouseDown);
    stage?.removeEventListener(MouseEvent.MOUSE_MOVE, this._mouseMove);
    stage?.removeEventListener(MouseEvent.MOUSE_UP, this._mouseUp);
    if (this._stage3D) this._stage3D.visible = false;
    this._listening = null;
  };

  private _frame = (): void => {
    if (this._stage3D && this._stage3D.visible !== this.visible) this._stage3D.visible = this.visible;
    if (this.visible) this.render();
  };

  /** eventos de objetos 2D por cima da vista não atravessam para a cena */
  private _onScene(e: MouseEvent): boolean {
    return this.visible && (e.target === this._listening || e.target === this);
  }

  private _mouseDown = (e: MouseEvent): void => {
    this._down = this._onScene(e) ? { x: e.stageX, y: e.stageY, mesh: this.pick(e.stageX, e.stageY) } : null;
  };

  private _mouseUp = (e: MouseEvent): void => {
    const down = this._down;
    this._down = null;
    if (!down?.mesh || !this._onScene(e) || Math.hypot(e.stageX - down.x, e.stageY - down.y) > CLICK_SLOP) return;
    const hit = this.pickHit(e.stageX, e.stageY);
    if (hit?.mesh !== down.mesh) return;
    hit.mesh.dispatchEvent(new MouseEvent3D(MouseEvent3D.CLICK, e.stageX, e.stageY, hit.position));
  };

  private _mouseMove = (e: MouseEvent): void => {
    if (e.buttonDown || (!this._over && !hasHoverListener(this.scene))) return;
    const hit = this._onScene(e) ? this.pickHit(e.stageX, e.stageY) : null;
    const mesh = hit?.mesh ?? null;
    if (mesh === this._over) return;
    const previous = this._over;
    this._over = mesh;
    previous?.dispatchEvent(new MouseEvent3D(MouseEvent3D.MOUSE_OUT, e.stageX, e.stageY));
    mesh?.dispatchEvent(new MouseEvent3D(MouseEvent3D.MOUSE_OVER, e.stageX, e.stageY, hit!.position));
  };
}
