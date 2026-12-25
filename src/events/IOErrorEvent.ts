import { ErrorEvent } from "./ErrorEvent";

export class IOErrorEvent extends ErrorEvent {
  static readonly IO_ERROR = "ioError";
  static readonly NETWORK_ERROR = "networkError";
  static readonly DISK_ERROR = "diskError";
  static readonly VERIFY_ERROR = "verifyError";

  override clone(): IOErrorEvent {
    return new IOErrorEvent(this.type, this.bubbles, this.cancelable, this.text, this.errorID);
  }

  override toString(): string {
    return this.formatToString("IOErrorEvent", "type", "bubbles", "cancelable", "eventPhase", "text");
  }
}
