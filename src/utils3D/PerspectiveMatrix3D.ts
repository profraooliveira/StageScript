import { Matrix3D } from "../geom/Matrix3D";
import { Vector3D } from "../geom/Vector3D";

type V = [number, number, number];

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a: V): V => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

/** Porta da classe utilitária `PerspectiveMatrix3D` do AS3 (z do clip-space em 0..1). */
export class PerspectiveMatrix3D extends Matrix3D {
  lookAtLH(eye: Vector3D, at: Vector3D, up: Vector3D): void {
    const e: V = [eye.x, eye.y, eye.z];
    this._lookAt(e, normalize(sub([at.x, at.y, at.z], e)), [up.x, up.y, up.z]);
  }

  lookAtRH(eye: Vector3D, at: Vector3D, up: Vector3D): void {
    const e: V = [eye.x, eye.y, eye.z];
    this._lookAt(e, normalize(sub(e, [at.x, at.y, at.z])), [up.x, up.y, up.z]);
  }

  perspectiveLH(width: number, height: number, zNear: number, zFar: number): void {
    this._perspective(2 * zNear / width, 2 * zNear / height, 0, 0, zFar / (zFar - zNear), 1, zNear * zFar / (zNear - zFar));
  }

  perspectiveRH(width: number, height: number, zNear: number, zFar: number): void {
    this._perspective(2 * zNear / width, 2 * zNear / height, 0, 0, zFar / (zNear - zFar), -1, zNear * zFar / (zNear - zFar));
  }

  perspectiveFieldOfViewLH(fieldOfViewY: number, aspectRatio: number, zNear: number, zFar: number): void {
    const yScale = 1 / Math.tan(fieldOfViewY / 2);
    this._perspective(yScale / aspectRatio, yScale, 0, 0, zFar / (zFar - zNear), 1, zNear * zFar / (zNear - zFar));
  }

  perspectiveFieldOfViewRH(fieldOfViewY: number, aspectRatio: number, zNear: number, zFar: number): void {
    const yScale = 1 / Math.tan(fieldOfViewY / 2);
    this._perspective(yScale / aspectRatio, yScale, 0, 0, zFar / (zNear - zFar), -1, zNear * zFar / (zNear - zFar));
  }

  perspectiveOffCenterLH(left: number, right: number, bottom: number, top: number, zNear: number, zFar: number): void {
    this._perspective(
      2 * zNear / (right - left), 2 * zNear / (top - bottom),
      (left + right) / (left - right), (top + bottom) / (bottom - top),
      zFar / (zFar - zNear), 1, zNear * zFar / (zNear - zFar),
    );
  }

  perspectiveOffCenterRH(left: number, right: number, bottom: number, top: number, zNear: number, zFar: number): void {
    this._perspective(
      2 * zNear / (right - left), 2 * zNear / (top - bottom),
      (left + right) / (right - left), (top + bottom) / (top - bottom),
      zFar / (zNear - zFar), -1, zNear * zFar / (zNear - zFar),
    );
  }

  orthoLH(width: number, height: number, zNear: number, zFar: number): void {
    this._ortho(2 / width, 2 / height, 1 / (zFar - zNear), 0, 0, zNear / (zNear - zFar));
  }

  orthoRH(width: number, height: number, zNear: number, zFar: number): void {
    this._ortho(2 / width, 2 / height, 1 / (zNear - zFar), 0, 0, zNear / (zNear - zFar));
  }

  orthoOffCenterLH(left: number, right: number, bottom: number, top: number, zNear: number, zFar: number): void {
    this._ortho(
      2 / (right - left), 2 / (top - bottom), 1 / (zFar - zNear),
      (left + right) / (left - right), (top + bottom) / (bottom - top), zNear / (zNear - zFar),
    );
  }

  orthoOffCenterRH(left: number, right: number, bottom: number, top: number, zNear: number, zFar: number): void {
    this._ortho(
      2 / (right - left), 2 / (top - bottom), 1 / (zNear - zFar),
      (left + right) / (left - right), (top + bottom) / (bottom - top), zNear / (zNear - zFar),
    );
  }

  private _lookAt(eye: V, zaxis: V, up: V): void {
    const xaxis = normalize(cross(up, zaxis));
    const yaxis = cross(zaxis, xaxis);
    this.rawData = [
      xaxis[0], yaxis[0], zaxis[0], 0,
      xaxis[1], yaxis[1], zaxis[1], 0,
      xaxis[2], yaxis[2], zaxis[2], 0,
      -dot(xaxis, eye), -dot(yaxis, eye), -dot(zaxis, eye), 1,
    ];
  }

  private _perspective(xs: number, ys: number, ox: number, oy: number, zs: number, ws: number, zt: number): void {
    this.rawData = [xs, 0, 0, 0, 0, ys, 0, 0, ox, oy, zs, ws, 0, 0, zt, 0];
  }

  private _ortho(xs: number, ys: number, zs: number, tx: number, ty: number, tz: number): void {
    this.rawData = [xs, 0, 0, 0, 0, ys, 0, 0, 0, 0, zs, 0, tx, ty, tz, 1];
  }
}
