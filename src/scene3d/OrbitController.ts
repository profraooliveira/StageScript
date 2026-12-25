import type { IEventDispatcher } from "../utils/interfaces";
import { MouseEvent } from "../events/MouseEvent";
import { Vector3D } from "../geom/Vector3D";
import type { Camera3D } from "./Camera3D";
import { Object3D } from "./Object3D";

const DEG = Math.PI / 180;
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

/**
 * Órbita em torno de um alvo: arrastar gira, roda do mouse aproxima. `panAngle` 0 põe a câmera
 * no +z; `tiltAngle` positivo a levanta. `attach(stage)` liga a entrada; `update()` reaplica.
 */
export class OrbitController {
  enabled = true;
  /** graus por pixel arrastado */
  rotateSpeed = 0.4;
  /** fração da distância por passo da roda */
  zoomSpeed = 0.1;
  minTiltAngle = -85;
  maxTiltAngle = 85;
  minDistance = 1;
  maxDistance = 100;

  target: Vector3D;
  private _pan: number;
  private _tilt: number;
  private _distance: number;
  private _dispatcher: IEventDispatcher | null = null;
  private _last: { x: number; y: number } | null = null;

  constructor(public camera: Camera3D, target: Vector3D | Object3D = new Vector3D()) {
    this.target = target instanceof Object3D ? target.scenePosition : target;
    const d = new Vector3D(camera.x, camera.y, camera.z).subtract(this.target);
    this._distance = d.length || 10;
    this._pan = Math.atan2(d.x, d.z) / DEG;
    this._tilt = Math.asin(clamp(d.y / this._distance, -1, 1)) / DEG;
    this.update();
  }

  get panAngle(): number { return this._pan; }
  set panAngle(v: number) { this._pan = v; this.update(); }
  get tiltAngle(): number { return this._tilt; }
  set tiltAngle(v: number) { this._tilt = v; this.update(); }
  get distance(): number { return this._distance; }
  set distance(v: number) { this._distance = v; this.update(); }

  update(): void {
    this._tilt = clamp(this._tilt, this.minTiltAngle, this.maxTiltAngle);
    this._distance = clamp(this._distance, this.minDistance, this.maxDistance);
    const flat = Math.cos(this._tilt * DEG) * this._distance;
    this.camera.x = this.target.x + Math.sin(this._pan * DEG) * flat;
    this.camera.y = this.target.y + Math.sin(this._tilt * DEG) * this._distance;
    this.camera.z = this.target.z + Math.cos(this._pan * DEG) * flat;
    this.camera.lookAt(this.target);
  }

  attach(dispatcher: IEventDispatcher): void {
    this.detach();
    this._dispatcher = dispatcher;
    dispatcher.addEventListener(MouseEvent.MOUSE_DOWN, this._down);
    dispatcher.addEventListener(MouseEvent.MOUSE_MOVE, this._move);
    dispatcher.addEventListener(MouseEvent.MOUSE_UP, this._up);
    dispatcher.addEventListener(MouseEvent.MOUSE_WHEEL, this._wheel);
  }

  detach(): void {
    const d = this._dispatcher;
    if (!d) return;
    d.removeEventListener(MouseEvent.MOUSE_DOWN, this._down);
    d.removeEventListener(MouseEvent.MOUSE_MOVE, this._move);
    d.removeEventListener(MouseEvent.MOUSE_UP, this._up);
    d.removeEventListener(MouseEvent.MOUSE_WHEEL, this._wheel);
    this._dispatcher = null;
    this._last = null;
  }

  private _down = (e: MouseEvent): void => {
    this._last = { x: e.stageX, y: e.stageY };
  };

  private _move = (e: MouseEvent): void => {
    if (!this._last || !this.enabled) return;
    if (!e.buttonDown) {
      this._last = null;
      return;
    }
    this._pan -= (e.stageX - this._last.x) * this.rotateSpeed;
    this._tilt += (e.stageY - this._last.y) * this.rotateSpeed;
    this._last = { x: e.stageX, y: e.stageY };
    this.update();
  };

  private _up = (): void => {
    this._last = null;
  };

  private _wheel = (e: MouseEvent): void => {
    if (!this.enabled || !e.delta) return;
    this.distance = this._distance * (e.delta > 0 ? 1 - this.zoomSpeed : 1 + this.zoomSpeed);
  };
}
