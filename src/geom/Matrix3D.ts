import { Orientation3D } from "./Orientation3D";
import { Vector3D } from "./Vector3D";

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** out = a * b (ordem de coluna). */
function multiply(a: ArrayLike<number>, b: ArrayLike<number>): number[] {
  const out = new Array<number>(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[row]! * b[col * 4]! + a[4 + row]! * b[col * 4 + 1]! +
        a[8 + row]! * b[col * 4 + 2]! + a[12 + row]! * b[col * 4 + 3]!;
    }
  }
  return out;
}

function rotationData(degrees: number, axis: Vector3D, pivot: Vector3D | null): number[] {
  const n = axis.clone();
  n.normalize();
  const rad = (degrees * Math.PI) / 180;
  const c = Math.cos(rad), s = Math.sin(rad), t = 1 - c;
  const { x, y, z } = n;
  const m = [
    t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0,
    t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0,
    t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0,
    0, 0, 0, 1,
  ];
  if (pivot) {
    m[12] = pivot.x - (m[0]! * pivot.x + m[4]! * pivot.y + m[8]! * pivot.z);
    m[13] = pivot.y - (m[1]! * pivot.x + m[5]! * pivot.y + m[9]! * pivot.z);
    m[14] = pivot.z - (m[2]! * pivot.x + m[6]! * pivot.y + m[10]! * pivot.z);
  }
  return m;
}

const translationData = (x: number, y: number, z: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const scaleData = (x: number, y: number, z: number) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];

/** Quaternion (x,y,z,w) de uma rotação pura dada pelas três colunas unitárias. */
function quaternionFrom(cx: Vector3D, cy: Vector3D, cz: Vector3D): Vector3D {
  const m00 = cx.x, m10 = cx.y, m20 = cx.z;
  const m01 = cy.x, m11 = cy.y, m21 = cy.z;
  const m02 = cz.x, m12 = cz.y, m22 = cz.z;
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    return new Vector3D((m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4);
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return new Vector3D(s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s);
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return new Vector3D((m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s);
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return new Vector3D((m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s);
}

function slerp(a: Vector3D, b: Vector3D, t: number): Vector3D {
  let dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  const sign = dot < 0 ? -1 : 1;
  dot *= sign;
  let wa = 1 - t, wb = t;
  if (dot < 0.9995) {
    const theta = Math.acos(dot);
    wa = Math.sin((1 - t) * theta) / Math.sin(theta);
    wb = Math.sin(t * theta) / Math.sin(theta);
  }
  wb *= sign;
  const q = new Vector3D(a.x * wa + b.x * wb, a.y * wa + b.y * wb, a.z * wa + b.z * wb, a.w * wa + b.w * wb);
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  return new Vector3D(q.x / len, q.y / len, q.z / len, q.w / len);
}

export class Matrix3D {
  /** @internal Dados em ordem de coluna (leitura/escrita direta, sem cópia). */
  _data: number[] = IDENTITY.slice();

  constructor(v: ArrayLike<number> | null = null) {
    if (v && v.length === 16) this._data = Array.from(v);
  }

  get rawData(): number[] { return this._data.slice(); }
  set rawData(v: ArrayLike<number>) { this.copyRawDataFrom(v); }

  get position(): Vector3D { return new Vector3D(this._data[12], this._data[13], this._data[14]); }
  set position(p: Vector3D) { this._data[12] = p.x; this._data[13] = p.y; this._data[14] = p.z; }

  get determinant(): number {
    const m = this._data;
    const [a0, a1, a2, a3, a4, a5] = Matrix3D._minors(m, 0, 4);
    const [b0, b1, b2, b3, b4, b5] = Matrix3D._minors(m, 8, 12);
    return a0! * b5! - a1! * b4! + a2! * b3! + a3! * b2! - a4! * b1! + a5! * b0!;
  }

  private static _minors(m: number[], i: number, j: number): number[] {
    const pair = (p: number, q: number) => m[i + p]! * m[j + q]! - m[i + q]! * m[j + p]!;
    return [pair(0, 1), pair(0, 2), pair(0, 3), pair(1, 2), pair(1, 3), pair(2, 3)];
  }

  identity(): void { this._data = IDENTITY.slice(); }
  clone(): Matrix3D { return new Matrix3D(this._data); }
  copyFrom(source: Matrix3D): void { this._data = source._data.slice(); }
  copyToMatrix3D(dest: Matrix3D): void { dest._data = this._data.slice(); }

  /** this = lhs * this: `lhs` é aplicada depois. */
  append(lhs: Matrix3D): void { this._data = multiply(lhs._data, this._data); }
  /** this = this * rhs: `rhs` é aplicada antes. */
  prepend(rhs: Matrix3D): void { this._data = multiply(this._data, rhs._data); }

  appendRotation(degrees: number, axis: Vector3D, pivotPoint: Vector3D | null = null): void {
    this._data = multiply(rotationData(degrees, axis, pivotPoint), this._data);
  }
  prependRotation(degrees: number, axis: Vector3D, pivotPoint: Vector3D | null = null): void {
    this._data = multiply(this._data, rotationData(degrees, axis, pivotPoint));
  }
  appendTranslation(x: number, y: number, z: number): void { this._data = multiply(translationData(x, y, z), this._data); }
  prependTranslation(x: number, y: number, z: number): void { this._data = multiply(this._data, translationData(x, y, z)); }
  appendScale(x: number, y: number, z: number): void { this._data = multiply(scaleData(x, y, z), this._data); }
  prependScale(x: number, y: number, z: number): void { this._data = multiply(this._data, scaleData(x, y, z)); }

  /** Devolve false (sem alterar) se a matriz não for inversível. */
  invert(): boolean {
    const det = this.determinant;
    if (Math.abs(det) < 1e-11) return false;
    const m = this._data;
    const [a0, a1, a2, a3, a4, a5] = Matrix3D._minors(m, 0, 4) as [number, number, number, number, number, number];
    const [b0, b1, b2, b3, b4, b5] = Matrix3D._minors(m, 8, 12) as [number, number, number, number, number, number];
    const [m00, m01, m02, m03, m10, m11, m12, m13, m20, m21, m22, m23, m30, m31, m32, m33] = m as [
      number, number, number, number, number, number, number, number,
      number, number, number, number, number, number, number, number];
    this._data = [
      m11 * b5 - m12 * b4 + m13 * b3,
      -m01 * b5 + m02 * b4 - m03 * b3,
      m31 * a5 - m32 * a4 + m33 * a3,
      -m21 * a5 + m22 * a4 - m23 * a3,
      -m10 * b5 + m12 * b2 - m13 * b1,
      m00 * b5 - m02 * b2 + m03 * b1,
      -m30 * a5 + m32 * a2 - m33 * a1,
      m20 * a5 - m22 * a2 + m23 * a1,
      m10 * b4 - m11 * b2 + m13 * b0,
      -m00 * b4 + m01 * b2 - m03 * b0,
      m30 * a4 - m31 * a2 + m33 * a0,
      -m20 * a4 + m21 * a2 - m23 * a0,
      -m10 * b3 + m11 * b1 - m12 * b0,
      m00 * b3 - m01 * b1 + m02 * b0,
      -m30 * a3 + m31 * a1 - m32 * a0,
      m20 * a3 - m21 * a1 + m22 * a0,
    ].map((v) => v / det);
    return true;
  }

  transpose(): void {
    const m = this._data;
    this._data = m.map((_, i) => m[(i % 4) * 4 + Math.floor(i / 4)]!);
  }

  copyRawDataFrom(vector: ArrayLike<number>, index = 0, transpose = false): void {
    if (vector.length - index < 16) throw new RangeError("São necessários 16 valores.");
    this._data = Array.from({ length: 16 }, (_, i) => vector[index + i]!);
    if (transpose) this.transpose();
  }
  copyRawDataTo(vector: { [i: number]: number }, index = 0, transpose = false): void {
    for (let i = 0; i < 16; i++) {
      vector[index + i] = this._data[transpose ? (i % 4) * 4 + Math.floor(i / 4) : i]!;
    }
  }

  private static _check(n: number): void {
    if (n < 0 || n > 3) throw new RangeError("Índice deve estar entre 0 e 3.");
  }
  copyColumnFrom(column: number, v: Vector3D): void {
    Matrix3D._check(column);
    this._data.splice(column * 4, 4, v.x, v.y, v.z, v.w);
  }
  copyColumnTo(column: number, v: Vector3D): void {
    Matrix3D._check(column);
    const i = column * 4;
    v.x = this._data[i]!; v.y = this._data[i + 1]!; v.z = this._data[i + 2]!; v.w = this._data[i + 3]!;
  }
  copyRowFrom(row: number, v: Vector3D): void {
    Matrix3D._check(row);
    const d = this._data;
    d[row] = v.x; d[row + 4] = v.y; d[row + 8] = v.z; d[row + 12] = v.w;
  }
  copyRowTo(row: number, v: Vector3D): void {
    Matrix3D._check(row);
    const d = this._data;
    v.x = d[row]!; v.y = d[row + 4]!; v.z = d[row + 8]!; v.w = d[row + 12]!;
  }

  private _transform(x: number, y: number, z: number, w: number): Vector3D {
    const d = this._data;
    return new Vector3D(
      d[0]! * x + d[4]! * y + d[8]! * z + d[12]! * w,
      d[1]! * x + d[5]! * y + d[9]! * z + d[13]! * w,
      d[2]! * x + d[6]! * y + d[10]! * z + d[14]! * w,
      d[3]! * x + d[7]! * y + d[11]! * z + d[15]! * w,
    );
  }
  transformVector(v: Vector3D): Vector3D { return this._transform(v.x, v.y, v.z, 1); }
  /** Ignora a translação. */
  deltaTransformVector(v: Vector3D): Vector3D { return this._transform(v.x, v.y, v.z, 0); }

  transformVectors(vin: ArrayLike<number>, vout: { [i: number]: number }): void {
    for (let i = 0; i + 2 < vin.length; i += 3) {
      const r = this._transform(vin[i]!, vin[i + 1]!, vin[i + 2]!, 1);
      vout[i] = r.x; vout[i + 1] = r.y; vout[i + 2] = r.z;
    }
  }

  /** [translação, rotação, escala]; ângulos em radianos, como no AS3. */
  decompose(orientationStyle: string = Orientation3D.EULER_ANGLES): Vector3D[] {
    const d = this._data;
    const cx = new Vector3D(d[0], d[1], d[2]);
    const cy = new Vector3D(d[4], d[5], d[6]);
    const cz = new Vector3D(d[8], d[9], d[10]);
    const scale = new Vector3D(cx.length, cy.length, cz.length);
    if (cx.dotProduct(cy.crossProduct(cz)) < 0) scale.z = -scale.z;
    if (scale.x !== 0) cx.scaleBy(1 / scale.x);
    if (scale.y !== 0) cy.scaleBy(1 / scale.y);
    if (scale.z !== 0) cz.scaleBy(1 / scale.z);

    let rotation: Vector3D;
    if (orientationStyle === Orientation3D.EULER_ANGLES) {
      const sinY = Math.max(-1, Math.min(1, -cx.z));
      rotation = Math.abs(sinY) < 0.9999999
        ? new Vector3D(Math.atan2(cy.z, cz.z), Math.asin(sinY), Math.atan2(cx.y, cx.x))
        : new Vector3D(0, Math.asin(sinY), Math.atan2(-cy.x, cy.y));
    } else {
      rotation = quaternionFrom(cx, cy, cz);
      if (orientationStyle === Orientation3D.AXIS_ANGLE) {
        const angle = 2 * Math.acos(Math.max(-1, Math.min(1, rotation.w)));
        const s = Math.sqrt(Math.max(0, 1 - rotation.w * rotation.w));
        rotation = s < 1e-9
          ? new Vector3D(1, 0, 0, 0)
          : new Vector3D(rotation.x / s, rotation.y / s, rotation.z / s, angle);
      }
    }
    return [this.position, rotation, scale];
  }

  recompose(components: Vector3D[], orientationStyle: string = Orientation3D.EULER_ANGLES): boolean {
    const [t, r, s] = components;
    if (!t || !r || !s || s.x === 0 || s.y === 0 || s.z === 0) return false;
    let data: number[];
    if (orientationStyle === Orientation3D.EULER_ANGLES) {
      const cx = Math.cos(r.x), sx = Math.sin(r.x);
      const cy = Math.cos(r.y), sy = Math.sin(r.y);
      const cz = Math.cos(r.z), sz = Math.sin(r.z);
      data = [
        cy * cz, cy * sz, -sy, 0,
        sx * sy * cz - cx * sz, sx * sy * sz + cx * cz, sx * cy, 0,
        cx * sy * cz + sx * sz, cx * sy * sz - sx * cz, cx * cy, 0,
        0, 0, 0, 1,
      ];
    } else {
      let { x, y, z, w } = r;
      if (orientationStyle === Orientation3D.AXIS_ANGLE) {
        const half = Math.sin(r.w / 2);
        x = r.x * half; y = r.y * half; z = r.z * half; w = Math.cos(r.w / 2);
      }
      data = [
        1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
        2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
        2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
        0, 0, 0, 1,
      ];
    }
    for (let i = 0; i < 3; i++) {
      data[i]! *= s.x;
      data[4 + i]! *= s.y;
      data[8 + i]! *= s.z;
    }
    data[12] = t.x; data[13] = t.y; data[14] = t.z;
    this._data = data;
    return true;
  }

  static interpolate(thisMat: Matrix3D, toMat: Matrix3D, percent: number): Matrix3D {
    const a = thisMat.decompose(Orientation3D.QUATERNION);
    const b = toMat.decompose(Orientation3D.QUATERNION);
    const lerp = (i: number) => {
      const from = a[i]!.clone();
      const delta = b[i]!.subtract(from);
      delta.scaleBy(percent);
      return from.add(delta);
    };
    const out = new Matrix3D();
    out.recompose([lerp(0), slerp(a[1]!, b[1]!, percent), lerp(2)], Orientation3D.QUATERNION);
    return out;
  }

  interpolateTo(toMat: Matrix3D, percent: number): void {
    this._data = Matrix3D.interpolate(this, toMat, percent)._data;
  }

  /** Gira o objeto para que o vetor local `at` aponte para `pos`, preservando posição e escala. */
  pointAt(pos: Vector3D, at: Vector3D | null = null, up: Vector3D | null = null): void {
    const localAt = (at ?? new Vector3D(0, -1, 0)).clone();
    const localUp = (up ?? new Vector3D(0, 0, -1)).clone();
    const [position, , scale] = this.decompose();
    const forward = pos.subtract(position!);
    if (forward.lengthSquared === 0) return;

    const basis = (dir: Vector3D, upHint: Vector3D): [Vector3D, Vector3D, Vector3D] => {
      dir.normalize();
      let side = upHint.crossProduct(dir);
      if (side.lengthSquared < 1e-12) {
        side = (Math.abs(dir.x) < 0.9 ? Vector3D.X_AXIS : Vector3D.Y_AXIS).crossProduct(dir);
      }
      side.normalize();
      return [dir, dir.crossProduct(side), side];
    };
    const local = basis(localAt, localUp);
    const world = basis(forward, localUp);

    const data = IDENTITY.slice();
    for (let col = 0; col < 3; col++) {
      const axis = (["x", "y", "z"] as const)[col]!;
      for (let row = 0; row < 3; row++) {
        const r = (["x", "y", "z"] as const)[row]!;
        data[col * 4 + row] = (world[0][r] * local[0][axis] + world[1][r] * local[1][axis] + world[2][r] * local[2][axis]);
      }
    }
    const s = [scale!.x, scale!.y, scale!.z];
    for (let col = 0; col < 3; col++) for (let row = 0; row < 3; row++) data[col * 4 + row]! *= s[col]!;
    data[12] = position!.x; data[13] = position!.y; data[14] = position!.z;
    this._data = data;
  }
}
