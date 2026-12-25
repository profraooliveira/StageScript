import { Matrix3D } from "./Matrix3D";
import { Point } from "./Point";

/** Largura de referência entre fieldOfView e focalLength (padrão do Flash: palco de 500px). */
const DEFAULT_WIDTH = 500;

export class PerspectiveProjection {
  private _fieldOfView = 55;
  private _center = new Point(250, 250);
  /** @internal Largura do palco usada no cálculo da distância focal. */
  _width = DEFAULT_WIDTH;

  get fieldOfView(): number { return this._fieldOfView; }
  set fieldOfView(value: number) {
    if (!(value > 0 && value < 180)) throw new RangeError("fieldOfView deve estar entre 0 e 180.");
    this._fieldOfView = value;
  }

  get focalLength(): number {
    return this._width / 2 / Math.tan((this._fieldOfView * Math.PI) / 360);
  }
  set focalLength(value: number) {
    if (!(value > 0)) throw new RangeError("focalLength deve ser maior que zero.");
    this._fieldOfView = (Math.atan(this._width / 2 / value) * 360) / Math.PI;
  }

  get projectionCenter(): Point { return this._center.clone(); }
  set projectionCenter(p: Point) { this._center = p.clone(); }

  toMatrix3D(): Matrix3D {
    const f = this.focalLength;
    return new Matrix3D([f, 0, 0, 0, 0, f, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0]);
  }
}
