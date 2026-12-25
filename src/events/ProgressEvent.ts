import { Event } from "./Event";

export class ProgressEvent extends Event {
  static readonly PROGRESS = "progress";
  static readonly SOCKET_DATA = "socketData";

  bytesLoaded: number;
  bytesTotal: number;

  constructor(type: string, bubbles = false, cancelable = false, bytesLoaded = 0, bytesTotal = 0) {
    super(type, bubbles, cancelable);
    this.bytesLoaded = bytesLoaded;
    this.bytesTotal = bytesTotal;
  }

  override clone(): ProgressEvent {
    return new ProgressEvent(this.type, this.bubbles, this.cancelable, this.bytesLoaded, this.bytesTotal);
  }

  override toString(): string {
    return this.formatToString("ProgressEvent", "type", "bubbles", "cancelable", "eventPhase", "bytesLoaded", "bytesTotal");
  }
}
