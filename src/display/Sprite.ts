import type { Rectangle } from "../geom/Rectangle";
import type { DisplayObject } from "./DisplayObject";
import { DisplayObjectContainer } from "./DisplayObjectContainer";
import { Graphics } from "./Graphics";
import type { Stage } from "./Stage";

export class Sprite extends DisplayObjectContainer {
  readonly graphics: Graphics = new Graphics();
  buttonMode = false;
  useHandCursor = true;
  hitArea: Sprite | null = null;
  /** @internal */ _dropTarget: DisplayObject | null = null;
  /** @internal */ _dragStage: Stage | null = null;

  get dropTarget(): DisplayObject | null {
    return this._dropTarget;
  }

  startDrag(lockCenter = false, bounds: Rectangle | null = null): void {
    this.stage?._startDrag(this, lockCenter, bounds);
  }

  stopDrag(): void {
    (this._dragStage ?? this.stage)?._stopDrag();
  }

  override _renderSelf(ctx: CanvasRenderingContext2D): void {
    this.graphics._render(ctx);
  }

  override _getSelfBounds(): Rectangle {
    return this.graphics._getBounds();
  }

  override _getSelfRect(): Rectangle {
    return this.graphics._getBounds(false);
  }

  override _hitTestSelf(localX: number, localY: number): boolean {
    return this.graphics._hitTest(localX, localY);
  }

  override _tracePath(ctx: CanvasRenderingContext2D): void {
    this.graphics._tracePath(ctx);
  }

  override _cursor(): string | null {
    return this.buttonMode && this.useHandCursor ? "pointer" : null;
  }
}
