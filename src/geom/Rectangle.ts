import { Point } from "./Point";

export class Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;

  constructor(x = 0, y = 0, width = 0, height = 0) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }

  get left(): number { return this.x; }
  set left(v: number) { this.width += this.x - v; this.x = v; }
  get right(): number { return this.x + this.width; }
  set right(v: number) { this.width = v - this.x; }
  get top(): number { return this.y; }
  set top(v: number) { this.height += this.y - v; this.y = v; }
  get bottom(): number { return this.y + this.height; }
  set bottom(v: number) { this.height = v - this.y; }

  get topLeft(): Point { return new Point(this.left, this.top); }
  set topLeft(p: Point) { this.left = p.x; this.top = p.y; }
  get bottomRight(): Point { return new Point(this.right, this.bottom); }
  set bottomRight(p: Point) { this.right = p.x; this.bottom = p.y; }
  get size(): Point { return new Point(this.width, this.height); }
  set size(p: Point) { this.width = p.x; this.height = p.y; }

  clone(): Rectangle { return new Rectangle(this.x, this.y, this.width, this.height); }
  isEmpty(): boolean { return this.width <= 0 || this.height <= 0; }
  setEmpty(): void { this.x = this.y = this.width = this.height = 0; }
  setTo(x: number, y: number, width: number, height: number): void {
    this.x = x; this.y = y; this.width = width; this.height = height;
  }
  copyFrom(r: Rectangle): void { this.setTo(r.x, r.y, r.width, r.height); }
  equals(r: Rectangle): boolean {
    return this.x === r.x && this.y === r.y && this.width === r.width && this.height === r.height;
  }

  contains(x: number, y: number): boolean {
    return x >= this.x && x < this.right && y >= this.y && y < this.bottom;
  }
  containsPoint(p: Point): boolean { return this.contains(p.x, p.y); }
  containsRect(r: Rectangle): boolean {
    if (r.width <= 0 || r.height <= 0) {
      return r.x > this.x && r.y > this.y && r.right < this.right && r.bottom < this.bottom;
    }
    return r.x >= this.x && r.y >= this.y && r.right <= this.right && r.bottom <= this.bottom;
  }

  inflate(dx: number, dy: number): void {
    this.x -= dx; this.y -= dy; this.width += 2 * dx; this.height += 2 * dy;
  }
  inflatePoint(p: Point): void { this.inflate(p.x, p.y); }
  offset(dx: number, dy: number): void { this.x += dx; this.y += dy; }
  offsetPoint(p: Point): void { this.offset(p.x, p.y); }

  intersection(r: Rectangle): Rectangle {
    const x = Math.max(this.x, r.x);
    const y = Math.max(this.y, r.y);
    const w = Math.min(this.right, r.right) - x;
    const h = Math.min(this.bottom, r.bottom) - y;
    if (this.isEmpty() || r.isEmpty() || w <= 0 || h <= 0) return new Rectangle();
    return new Rectangle(x, y, w, h);
  }
  intersects(r: Rectangle): boolean { return !this.intersection(r).isEmpty(); }

  union(r: Rectangle): Rectangle {
    if (this.isEmpty()) return r.clone();
    if (r.isEmpty()) return this.clone();
    const x = Math.min(this.x, r.x);
    const y = Math.min(this.y, r.y);
    return new Rectangle(x, y, Math.max(this.right, r.right) - x, Math.max(this.bottom, r.bottom) - y);
  }

  toString(): string { return `(x=${this.x}, y=${this.y}, w=${this.width}, h=${this.height})`; }
}
