import { HtmlObject } from "./HtmlObject";
import { defaultTags } from "./registry";

/** `img`. Eventos: `Event.COMPLETE` e `IOErrorEvent.IO_ERROR`. */
export class HtmlImage extends HtmlObject {
  private get _img(): HTMLImageElement { return this.element as HTMLImageElement; }
  get source(): string { return this._img.getAttribute("src") ?? ""; }
  set source(value: string) { this._img.setAttribute("src", value); }
  get src(): string { return this.source; }
  set src(value: string) { this.source = value; }
  get alt(): string { return this._img.alt; }
  set alt(value: string) { this._img.alt = value; }
  get naturalWidth(): number { return this._img.naturalWidth; }
  get naturalHeight(): number { return this._img.naturalHeight; }
  get complete(): boolean { return this._img.complete; }
}

defaultTags.set(HtmlImage, "img");
