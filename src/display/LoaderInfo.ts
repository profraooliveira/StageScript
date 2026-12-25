import { EventDispatcher } from "../events/EventDispatcher";
import type { DisplayObject } from "./DisplayObject";
import type { Loader } from "./Loader";

export class LoaderInfo extends EventDispatcher {
  private _owner: Loader | null;
  /** @internal */ _content: DisplayObject | null = null;
  /** @internal */ _url: string | null = null;
  /** @internal */ _bytesLoaded = 0;
  /** @internal */ _bytesTotal = 0;
  /** @internal */ _width = 0;
  /** @internal */ _height = 0;

  constructor(loader: Loader | null = null) {
    super();
    this._owner = loader;
  }

  get loader(): Loader | null {
    return this._owner;
  }
  get content(): DisplayObject | null {
    return this._content;
  }
  get url(): string | null {
    return this._url;
  }
  get bytesLoaded(): number {
    return this._bytesLoaded;
  }
  get bytesTotal(): number {
    return this._bytesTotal;
  }
  get width(): number {
    return this._width;
  }
  get height(): number {
    return this._height;
  }
}
