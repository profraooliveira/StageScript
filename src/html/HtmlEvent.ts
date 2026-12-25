import { Event } from "../events/Event";

/** Evento vindo do DOM sem classe AS3 específica (inclusive CustomEvent de bibliotecas). */
export class HtmlEvent extends Event {
  /** `detail` do CustomEvent original. */
  detail: any;
  nativeEvent: any;

  constructor(type: string, bubbles = false, cancelable = false, detail: any = null, nativeEvent: any = null) {
    super(type, bubbles, cancelable);
    this.detail = detail;
    this.nativeEvent = nativeEvent;
  }

  override clone(): HtmlEvent {
    return new HtmlEvent(this.type, this.bubbles, this.cancelable, this.detail, this.nativeEvent);
  }
}
