export class Vector3D {
  static get X_AXIS(): Vector3D { return new Vector3D(1, 0, 0); }
  static get Y_AXIS(): Vector3D { return new Vector3D(0, 1, 0); }
  static get Z_AXIS(): Vector3D { return new Vector3D(0, 0, 1); }

  x: number;
  y: number;
  z: number;
  w: number;

  constructor(x = 0, y = 0, z = 0, w = 0) {
    this.x = x; this.y = y; this.z = z; this.w = w;
  }

  get lengthSquared(): number { return this.x * this.x + this.y * this.y + this.z * this.z; }
  get length(): number { return Math.sqrt(this.lengthSquared); }

  add(a: Vector3D): Vector3D { return new Vector3D(this.x + a.x, this.y + a.y, this.z + a.z); }
  subtract(a: Vector3D): Vector3D { return new Vector3D(this.x - a.x, this.y - a.y, this.z - a.z); }
  incrementBy(a: Vector3D): void { this.x += a.x; this.y += a.y; this.z += a.z; }
  decrementBy(a: Vector3D): void { this.x -= a.x; this.y -= a.y; this.z -= a.z; }
  scaleBy(s: number): void { this.x *= s; this.y *= s; this.z *= s; }
  negate(): void { this.x = -this.x; this.y = -this.y; this.z = -this.z; }

  /** Devolve o comprimento anterior. */
  normalize(): number {
    const len = this.length;
    if (len !== 0) this.scaleBy(1 / len);
    return len;
  }

  dotProduct(a: Vector3D): number { return this.x * a.x + this.y * a.y + this.z * a.z; }

  crossProduct(a: Vector3D): Vector3D {
    return new Vector3D(this.y * a.z - this.z * a.y, this.z * a.x - this.x * a.z, this.x * a.y - this.y * a.x, 1);
  }

  project(): void { this.x /= this.w; this.y /= this.w; this.z /= this.w; }

  clone(): Vector3D { return new Vector3D(this.x, this.y, this.z, this.w); }
  copyFrom(v: Vector3D): void { this.x = v.x; this.y = v.y; this.z = v.z; }
  setTo(x: number, y: number, z: number): void { this.x = x; this.y = y; this.z = z; }

  equals(v: Vector3D, allFour = false): boolean {
    return this.x === v.x && this.y === v.y && this.z === v.z && (!allFour || this.w === v.w);
  }
  nearEquals(v: Vector3D, tolerance: number, allFour = false): boolean {
    return Math.abs(this.x - v.x) < tolerance && Math.abs(this.y - v.y) < tolerance &&
      Math.abs(this.z - v.z) < tolerance && (!allFour || Math.abs(this.w - v.w) < tolerance);
  }

  static angleBetween(a: Vector3D, b: Vector3D): number {
    const cos = a.dotProduct(b) / (a.length * b.length);
    return Math.acos(Math.max(-1, Math.min(1, cos)));
  }
  static distance(a: Vector3D, b: Vector3D): number { return a.subtract(b).length; }

  toString(): string { return `Vector3D(${this.x}, ${this.y}, ${this.z})`; }
}
