export class Point {
  x: number;
  y: number;

  constructor(x = 0, y = 0) {
    this.x = x;
    this.y = y;
  }

  get length(): number { return Math.sqrt(this.x * this.x + this.y * this.y); }

  add(v: Point): Point { return new Point(this.x + v.x, this.y + v.y); }
  subtract(v: Point): Point { return new Point(this.x - v.x, this.y - v.y); }
  clone(): Point { return new Point(this.x, this.y); }
  equals(other: Point): boolean { return this.x === other.x && this.y === other.y; }
  offset(dx: number, dy: number): void { this.x += dx; this.y += dy; }
  setTo(x: number, y: number): void { this.x = x; this.y = y; }
  copyFrom(source: Point): void { this.x = source.x; this.y = source.y; }

  normalize(thickness: number): void {
    const len = this.length;
    if (len === 0) return;
    this.x *= thickness / len;
    this.y *= thickness / len;
  }

  static distance(a: Point, b: Point): number { return a.subtract(b).length; }

  /** f = 1 devolve pt1; f = 0 devolve pt2. */
  static interpolate(pt1: Point, pt2: Point, f: number): Point {
    return new Point(pt2.x + f * (pt1.x - pt2.x), pt2.y + f * (pt1.y - pt2.y));
  }

  static polar(len: number, angle: number): Point {
    return new Point(len * Math.cos(angle), len * Math.sin(angle));
  }

  toString(): string { return `(x=${this.x}, y=${this.y})`; }
}
