import { Event } from "../events/Event";
import { EventDispatcher } from "../events/EventDispatcher";
import { IOErrorEvent } from "../events/IOErrorEvent";
import { ProgressEvent } from "../events/ProgressEvent";
import type { URLRequest } from "../net/URLRequest";
import { decodeImage, type ImageDecoder } from "./decodeImage";
import { fetchResource, resolveURL } from "./fetchResource";
import type { Object3D } from "./Object3D";

/** Lê um arquivo referenciado pelo modelo (caminho relativo a ele). */
export type ResourceReader = (uri: string) => Promise<Uint8Array>;

/**
 * Base dos carregadores de modelos: `load`/`loadBytes` despacham `ProgressEvent.PROGRESS`,
 * `Event.COMPLETE` (com o modelo em `content`) ou `IOErrorEvent.IO_ERROR`.
 */
export abstract class AssetLoader3D extends EventDispatcher {
  content: Object3D | null = null;
  bytesLoaded = 0;
  bytesTotal = 0;
  /** troque para decodificar imagens fora do navegador */
  imageDecoder: ImageDecoder = decodeImage;

  private _generation = 0;

  load(request: URLRequest | string): void {
    const url = typeof request === "string" ? request : request.url;
    this._run(url, (read) => read(url));
  }

  /** `data`: bytes ou texto do arquivo; `baseURL` resolve os arquivos externos. */
  loadBytes(data: ArrayBuffer | ArrayBufferView | string, baseURL = ""): void {
    const bytes =
      typeof data === "string"
        ? new TextEncoder().encode(data)
        : ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data);
    this._run(baseURL, async () => bytes);
  }

  /** @internal */
  abstract _parse(bytes: Uint8Array, read: ResourceReader): Promise<Object3D>;

  private _run(url: string, main: (read: ResourceReader) => Promise<Uint8Array>): void {
    const generation = ++this._generation;
    this.content = null;
    this.bytesLoaded = this.bytesTotal = 0;
    let finished = { loaded: 0, total: 0 };
    const fetch = async (target: string): Promise<Uint8Array> => {
      const bytes = await fetchResource(target, (loaded, total) => {
        if (generation !== this._generation) return;
        this.bytesLoaded = finished.loaded + loaded;
        this.bytesTotal = finished.total + Math.max(total, loaded);
        this.dispatchEvent(new ProgressEvent(ProgressEvent.PROGRESS, false, false, this.bytesLoaded, this.bytesTotal));
      });
      finished = { loaded: finished.loaded + bytes.length, total: finished.total + bytes.length };
      return bytes;
    };
    // os eventos são sempre assíncronos, como no Flash
    void Promise.resolve()
      .then(() => main(fetch))
      .then((bytes) => this._parse(bytes, (uri) => fetch(resolveURL(url, uri))))
      .then(
        (content) => {
          if (generation !== this._generation) return;
          this.content = content;
          this.dispatchEvent(new Event(Event.COMPLETE));
        },
        (error: unknown) => {
          if (generation !== this._generation) return;
          const message = error instanceof Error ? error.message : String(error);
          this.dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, `${url || "loadBytes"}: ${message}`));
        },
      );
  }
}
