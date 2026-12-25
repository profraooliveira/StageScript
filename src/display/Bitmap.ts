import { Rectangle } from "../geom/Rectangle";
import type { BitmapData } from "./BitmapData";
import { DisplayObject } from "./DisplayObject";

export class Bitmap extends DisplayObject {
  bitmapData: BitmapData | null;
  pixelSnapping: string;
  smoothing: boolean;
  /** @internal Região do bitmapData a exibir (quadros de spritesheet). */
  _sourceRect: Rectangle | null = null;

  constructor(bitmapData: BitmapData | null = null, pixelSnapping = "auto", smoothing = false) {
    super();
    this.bitmapData = bitmapData;
    this.pixelSnapping = pixelSnapping;
    this.smoothing = smoothing;
  }

  override _renderSelf(ctx: CanvasRenderingContext2D): void {
    const data = this.bitmapData;
    const source = data?._source;
    if (!data || !source) return;
    ctx.imageSmoothingEnabled = this.smoothing;
    const r = this._sourceRect;
    if (r) ctx.drawImage(source, r.x, r.y, r.width, r.height, 0, 0, r.width, r.height);
    else ctx.drawImage(source, 0, 0);
  }

  override _getSelfBounds(): Rectangle {
    const data = this.bitmapData;
    if (!data) return new Rectangle();
    const r = this._sourceRect;
    return r ? new Rectangle(0, 0, r.width, r.height) : new Rectangle(0, 0, data.width, data.height);
  }

  override _hitTestSelf(localX: number, localY: number): boolean {
    const b = this._getSelfBounds();
    return localX >= 0 && localY >= 0 && localX < b.width && localY < b.height;
  }
}
