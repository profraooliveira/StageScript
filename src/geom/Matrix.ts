import { Point } from "./Point";
import type { Vector3D } from "./Vector3D";

export class Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;

  constructor(a = 1, b = 0, c = 0, d = 1, tx = 0, ty = 0) {
    this.a = a; this.b = b; this.c = c; this.d = d; this.tx = tx; this.ty = ty;
  }

  setTo(a: number, b: number, c: number, d: number, tx: number, ty: number): void {
    this.a = a; this.b = b; this.c = c; this.d = d; this.tx = tx; this.ty = ty;
  }
  identity(): void { this.setTo(1, 0, 0, 1, 0, 0); }
  clone(): Matrix { return new Matrix(this.a, this.b, this.c, this.d, this.tx, this.ty); }
  copyFrom(m: Matrix): void { this.setTo(m.a, m.b, m.c, m.d, m.tx, m.ty); }

  /** Aplica `m` depois desta matriz. */
  concat(m: Matrix): void {
    const { a, b, c, d, tx, ty } = this;
    this.setTo(
      a * m.a + b * m.c,
      a * m.b + b * m.d,
      c * m.a + d * m.c,
      c * m.b + d * m.d,
      tx * m.a + ty * m.c + m.tx,
      tx * m.b + ty * m.d + m.ty,
    );
  }

  translate(dx: number, dy: number): void { this.tx += dx; this.ty += dy; }

  scale(sx: number, sy: number): void {
    this.a *= sx; this.c *= sx; this.tx *= sx;
    this.b *= sy; this.d *= sy; this.ty *= sy;
  }

  /** Ângulo em radianos. */
  rotate(angle: number): void {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    this.concat(new Matrix(cos, sin, -sin, cos, 0, 0));
  }

  invert(): void {
    const { a, b, c, d, tx, ty } = this;
    const det = a * d - b * c;
    if (det === 0) {
      this.setTo(0, 0, 0, 0, -tx, -ty);
      return;
    }
    this.setTo(d / det, -b / det, -c / det, a / det, (c * ty - d * tx) / det, (b * tx - a * ty) / det);
  }

  createBox(scaleX: number, scaleY: number, rotation = 0, tx = 0, ty = 0): void {
    this.identity();
    this.rotate(rotation);
    this.scale(scaleX, scaleY);
    this.translate(tx, ty);
  }

  createGradientBox(width: number, height: number, rotation = 0, tx = 0, ty = 0): void {
    this.createBox(width / 1638.4, height / 1638.4, rotation, tx + width / 2, ty + height / 2);
  }

  transformPoint(p: Point): Point {
    return new Point(this.a * p.x + this.c * p.y + this.tx, this.b * p.x + this.d * p.y + this.ty);
  }

  deltaTransformPoint(p: Point): Point {
    return new Point(this.a * p.x + this.c * p.y, this.b * p.x + this.d * p.y);
  }

  copyColumnFrom(column: number, v: Vector3D): void {
    if (column === 0) { this.a = v.x; this.b = v.y; }
    else if (column === 1) { this.c = v.x; this.d = v.y; }
    else if (column === 2) { this.tx = v.x; this.ty = v.y; }
    else throw new RangeError("column deve ser 0, 1 ou 2.");
  }
  copyColumnTo(column: number, v: Vector3D): void {
    if (column === 0) { v.x = this.a; v.y = this.b; v.z = 0; }
    else if (column === 1) { v.x = this.c; v.y = this.d; v.z = 0; }
    else if (column === 2) { v.x = this.tx; v.y = this.ty; v.z = 1; }
    else throw new RangeError("column deve ser 0, 1 ou 2.");
  }
  copyRowFrom(row: number, v: Vector3D): void {
    if (row === 0) { this.a = v.x; this.c = v.y; this.tx = v.z; }
    else if (row === 1) { this.b = v.x; this.d = v.y; this.ty = v.z; }
    else if (row !== 2) throw new RangeError("row deve ser 0, 1 ou 2.");
  }
  copyRowTo(row: number, v: Vector3D): void {
    if (row === 0) { v.x = this.a; v.y = this.c; v.z = this.tx; }
    else if (row === 1) { v.x = this.b; v.y = this.d; v.z = this.ty; }
    else if (row === 2) { v.x = 0; v.y = 0; v.z = 1; }
    else throw new RangeError("row deve ser 0, 1 ou 2.");
  }

  toString(): string {
    return `(a=${this.a}, b=${this.b}, c=${this.c}, d=${this.d}, tx=${this.tx}, ty=${this.ty})`;
  }
}
