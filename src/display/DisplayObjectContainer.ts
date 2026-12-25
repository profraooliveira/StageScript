import { Event } from "../events/Event";
import type { Point } from "../geom/Point";
import type { DisplayObject } from "./DisplayObject";
import { InteractiveObject } from "./InteractiveObject";

export class DisplayObjectContainer extends InteractiveObject {
  private _children: DisplayObject[] = [];
  mouseChildren = true;
  tabChildren = true;

  get numChildren(): number {
    return this._children.length;
  }

  override _displayChildren(): readonly DisplayObject[] {
    return this._children;
  }

  override _stageChildren(): readonly DisplayObject[] {
    return this._children;
  }

  addChild<T extends DisplayObject>(child: T): T {
    this._checkChild(child);
    return this.addChildAt(child, child.parent === this ? this._children.length - 1 : this._children.length);
  }

  addChildAt<T extends DisplayObject>(child: T, index: number): T {
    this._checkChild(child);
    this._checkIndex(index, this._children.length);
    if (child._parent === this) {
      this._children.splice(this._children.indexOf(child), 1);
      this._children.splice(index, 0, child);
      return child;
    }
    child._parent?.removeChild(child);
    this._children.splice(Math.min(index, this._children.length), 0, child);
    child._parent = this;
    child.dispatchEvent(new Event(Event.ADDED, true));
    if (child._parent === this && this._stage) child._setStage(this._stage);
    return child;
  }

  removeChild<T extends DisplayObject>(child: T): T {
    this.removeChildAt(this.getChildIndex(child));
    return child;
  }

  removeChildAt(index: number): DisplayObject {
    const child = this.getChildAt(index);
    child.dispatchEvent(new Event(Event.REMOVED, true));
    // um listener pode ter movido o filho durante o evento
    if (child._parent !== this) return child;
    child._setStage(null);
    if (child._parent !== this) return child;
    this._children.splice(this._children.indexOf(child), 1);
    child._parent = null;
    return child;
  }

  removeChildren(beginIndex = 0, endIndex = 0x7fffffff): void {
    if (!this._children.length && beginIndex === 0) return;
    const end = endIndex === 0x7fffffff ? this._children.length - 1 : endIndex;
    this._checkIndex(beginIndex, this._children.length - 1);
    this._checkIndex(end, this._children.length - 1);
    if (end < beginIndex) throw new RangeError("The supplied index is out of bounds.");
    const targets = this._children.slice(beginIndex, end + 1);
    for (const c of targets) if (c._parent === this) this.removeChild(c);
  }

  getChildAt(index: number): DisplayObject {
    this._checkIndex(index, this._children.length - 1);
    return this._children[index]!;
  }

  getChildByName(name: string): DisplayObject | null {
    return this._children.find((c) => c.name === name) ?? null;
  }

  getChildIndex(child: DisplayObject): number {
    const i = this._children.indexOf(child);
    if (i < 0) throw new Error("The supplied DisplayObject must be a child of the caller.");
    return i;
  }

  setChildIndex(child: DisplayObject, index: number): void {
    const from = this.getChildIndex(child);
    this._checkIndex(index, this._children.length - 1);
    this._children.splice(from, 1);
    this._children.splice(index, 0, child);
  }

  swapChildren(child1: DisplayObject, child2: DisplayObject): void {
    this.swapChildrenAt(this.getChildIndex(child1), this.getChildIndex(child2));
  }

  swapChildrenAt(index1: number, index2: number): void {
    const a = this.getChildAt(index1);
    const b = this.getChildAt(index2);
    this._children[index1] = b;
    this._children[index2] = a;
  }

  contains(child: DisplayObject): boolean {
    for (let o: DisplayObject | null = child; o; o = o.parent) if (o === this) return true;
    return false;
  }

  /** `point` em coordenadas do palco; do fundo para o topo. */
  getObjectsUnderPoint(point: Point): DisplayObject[] {
    const out: DisplayObject[] = [];
    const walk = (o: DisplayObject) => {
      for (const c of o._stageChildren()) {
        if (!c.visible || c._maskOwner) continue;
        const local = c.globalToLocal(point);
        if (c._hitTestSelf(local.x, local.y)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }

  private _checkChild(child: DisplayObject): void {
    if (!child) throw new TypeError("Parameter child must be non-null.");
    if ((child as DisplayObject) === this) throw new Error("An object cannot be added as a child of itself.");
    if (child._stage === (child as unknown)) throw new Error("A Stage cannot be added as a child.");
    if (child instanceof DisplayObjectContainer && child.contains(this)) {
      throw new Error("An object cannot be added as a child to one of its own children.");
    }
  }

  private _checkIndex(index: number, max: number): void {
    if (!Number.isInteger(index) || index < 0 || index > max) {
      throw new RangeError("The supplied index is out of bounds.");
    }
  }
}
