import type { Rectangle } from "../geom/Rectangle";
import { DisplayObject } from "./DisplayObject";
import { Graphics } from "./Graphics";

export class Shape extends DisplayObject {
  readonly graphics: Graphics = new Graphics();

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
}
