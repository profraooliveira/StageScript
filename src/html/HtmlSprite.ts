import { HtmlObject } from "./HtmlObject";
import { defaultTags } from "./registry";
import type { Rectangle } from "../geom/Rectangle";

/** Contêiner genérico (`div`, `section`...), o "Sprite" da página. */
export class HtmlSprite extends HtmlObject {
  /** @internal */ _stopDrag: (() => void) | null = null;
  /** @internal */ _buttonMode = false;
  /** @internal */ _useHandCursor = true;

  get buttonMode(): boolean { return this._buttonMode; }
  set buttonMode(value: boolean) {
    this._buttonMode = value;
    this._cursor();
  }

  get useHandCursor(): boolean { return this._useHandCursor; }
  set useHandCursor(value: boolean) {
    this._useHandCursor = value;
    this._cursor();
  }

  private _cursor(): void {
    this.element.style.cursor = this._buttonMode && this._useHandCursor ? "pointer" : "";
  }

  get mouseChildren(): boolean { return !Array.from(this.element.children).some((el) => (el as HTMLElement).style.pointerEvents === "none"); }
  set mouseChildren(value: boolean) {
    for (const el of Array.from(this.element.children)) (el as HTMLElement).style.pointerEvents = value ? "" : "none";
  }

  /** `bounds` limita x/y, como no AS3. */
  startDrag(lockCenter = false, bounds: Rectangle | null = null): void {
    this.stopDrag();
    const doc = this.element.ownerDocument;
    let last: { x: number; y: number } | null = null;
    const move = (e: any): void => {
      const point = { x: e.pageX ?? e.clientX, y: e.pageY ?? e.clientY };
      let dx = last ? point.x - last.x : 0;
      let dy = last ? point.y - last.y : 0;
      if (!last && lockCenter) {
        const box = this.getBounds();
        dx = point.x - (box.x + box.width / 2);
        dy = point.y - (box.y + box.height / 2);
      }
      last = point;
      let x = this.x + dx;
      let y = this.y + dy;
      if (bounds) {
        x = Math.min(Math.max(x, bounds.left), bounds.right);
        y = Math.min(Math.max(y, bounds.top), bounds.bottom);
      }
      this.x = x;
      this.y = y;
    };
    doc.addEventListener("mousemove", move, true);
    this._stopDrag = () => doc.removeEventListener("mousemove", move, true);
  }

  stopDrag(): void {
    this._stopDrag?.();
    this._stopDrag = null;
  }
}

defaultTags.set(HtmlSprite, "div");
