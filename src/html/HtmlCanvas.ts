import { HtmlObject } from "./HtmlObject";
import { defaultTags } from "./registry";

export class HtmlCanvas extends HtmlObject {
  get canvas(): HTMLCanvasElement { return this.element as HTMLCanvasElement; }
  /** Resolução do bitmap (`width`/`height` mudam só o tamanho na página). */
  get canvasWidth(): number { return this.canvas.width; }
  set canvasWidth(value: number) { this.canvas.width = value; }
  get canvasHeight(): number { return this.canvas.height; }
  set canvasHeight(value: number) { this.canvas.height = value; }
  get context2d(): CanvasRenderingContext2D | null { return this.canvas.getContext("2d"); }
  clear(): void { this.context2d?.clearRect(0, 0, this.canvasWidth, this.canvasHeight); }
}

defaultTags.set(HtmlCanvas, "canvas");
