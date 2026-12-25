import { Event } from "../events/Event";
import { EventDispatcher } from "../events/EventDispatcher";
import { IOErrorEvent } from "../events/IOErrorEvent";
import { ProgressEvent } from "../events/ProgressEvent";
import type { URLRequest } from "./URLRequest";
import { URLVariables } from "./URLVariables";

/** Sobre fetch. Com dataFormat BINARY, `data` é um ArrayBuffer (não há ByteArray). */
export class URLLoader extends EventDispatcher {
  data: any = null;
  dataFormat = "text";
  bytesLoaded = 0;
  bytesTotal = 0;
  private _abort: AbortController | null = null;

  constructor(request: URLRequest | null = null) {
    super();
    if (request) this.load(request);
  }

  load(request: URLRequest): void {
    this.close();
    const abort = new AbortController();
    this._abort = abort;
    this.data = null;
    this.bytesLoaded = this.bytesTotal = 0;
    void this._fetch(request, abort.signal);
  }

  close(): void {
    this._abort?.abort();
    this._abort = null;
  }

  private async _fetch(request: URLRequest, signal: AbortSignal): Promise<void> {
    let buffer: ArrayBuffer;
    let error = "";
    try {
      let url = request.url;
      const method = request.method.toUpperCase();
      const headers = new Headers(request.requestHeaders.map((h): [string, string] => [h.name, h.value]));
      if (request.contentType) headers.set("Content-Type", request.contentType);
      let body: BodyInit | null = null;
      if (request.data !== null && request.data !== undefined) {
        const data = request.data instanceof URLVariables ? request.data.toString() : request.data;
        if (method === "GET" || method === "HEAD") {
          url += (url.includes("?") ? "&" : "?") + String(data);
        } else {
          body = data as BodyInit;
          if (request.data instanceof URLVariables && !request.contentType) {
            headers.set("Content-Type", "application/x-www-form-urlencoded");
          }
        }
      }
      await Promise.resolve(); // permite registrar listeners depois de load()
      if (signal.aborted) return;
      this.dispatchEvent(new Event(Event.OPEN));
      const response = await fetch(url, { method, headers, body, signal });
      if (!response.ok) error = ` (HTTP ${response.status})`;
      buffer = await response.arrayBuffer();
    } catch {
      if (!signal.aborted) this._fail(request.url, "");
      return;
    }
    if (signal.aborted) return;
    this.bytesLoaded = this.bytesTotal = buffer.byteLength;
    if (this.dataFormat === "binary") this.data = buffer;
    else {
      const text = new TextDecoder().decode(buffer);
      try {
        this.data = this.dataFormat === "variables" ? new URLVariables(text) : text;
      } catch {
        this.data = text;
      }
    }
    if (error) return this._fail(request.url, error);
    this.dispatchEvent(
      new ProgressEvent(ProgressEvent.PROGRESS, false, false, this.bytesLoaded, this.bytesTotal),
    );
    this.dispatchEvent(new Event(Event.COMPLETE));
  }

  private _fail(url: string, detail: string): void {
    this.dispatchEvent(
      new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, `Error #2032: erro de stream: ${url}${detail}`),
    );
  }
}
