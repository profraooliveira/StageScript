import { Event } from "../events/Event";
import { IOErrorEvent } from "../events/IOErrorEvent";
import { ProgressEvent } from "../events/ProgressEvent";
import type { URLRequest } from "../net/URLRequest";
import { Bitmap } from "./Bitmap";
import { BitmapData } from "./BitmapData";
import type { DisplayObject } from "./DisplayObject";
import { DisplayObjectContainer } from "./DisplayObjectContainer";
import { LoaderInfo } from "./LoaderInfo";

/** Carrega imagens. `content` é um Bitmap, filho do Loader. */
export class Loader extends DisplayObjectContainer {
  private _info: LoaderInfo;
  private _loaded: DisplayObject | null = null;
  private _image: HTMLImageElement | null = null;
  private _requestId = 0;

  constructor() {
    super();
    this._info = new LoaderInfo(this);
  }

  get contentLoaderInfo(): LoaderInfo {
    return this._info;
  }

  get content(): DisplayObject | null {
    return this._loaded;
  }

  load(request: URLRequest, context: { checkPolicyFile?: boolean } | null = null): void {
    this.unload();
    const id = this._requestId;
    const url = request.url;
    this._info._url = url;
    const fail = () => {
      if (id !== this._requestId) return;
      this._image = null;
      this._info.dispatchEvent(
        new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, `Error #2035: URL não encontrado: ${url}`),
      );
    };
    if (typeof Image === "undefined") {
      queueMicrotask(fail);
      return;
    }
    const image = new Image();
    this._image = image;
    if (context?.checkPolicyFile) image.crossOrigin = "anonymous";
    image.onerror = fail;
    image.onload = () => {
      if (id !== this._requestId) return;
      this._image = null;
      const data = BitmapData._fromImage(image);
      const bitmap = new Bitmap(data);
      this._loaded = bitmap;
      this._info._content = bitmap;
      this._info._width = data.width;
      this._info._height = data.height;
      // O navegador não informa bytes de um <img>; usamos a área como total.
      const total = data.width * data.height * 4;
      this._info._bytesLoaded = this._info._bytesTotal = total;
      super.addChildAt(bitmap, 0);
      this._info.dispatchEvent(new ProgressEvent(ProgressEvent.PROGRESS, false, false, total, total));
      this._info.dispatchEvent(new Event(Event.INIT));
      this._info.dispatchEvent(new Event(Event.COMPLETE));
    };
    image.src = url;
  }

  close(): void {
    this._requestId++;
    if (this._image) {
      this._image.onload = this._image.onerror = null;
      this._image.src = "";
      this._image = null;
    }
  }

  unload(): void {
    this.close();
    const content = this._loaded;
    this._loaded = null;
    this._info._content = null;
    this._info._bytesLoaded = this._info._bytesTotal = 0;
    this._info._width = this._info._height = 0;
    if (content && content.parent === this) {
      super.removeChild(content);
      this._info.dispatchEvent(new Event(Event.UNLOAD));
    }
  }
}
