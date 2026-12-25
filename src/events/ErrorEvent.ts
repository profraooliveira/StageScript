import { TextEvent } from "./TextEvent";

export class ErrorEvent extends TextEvent {
  static readonly ERROR = "error";

  readonly errorID: number;

  constructor(type: string, bubbles = false, cancelable = false, text = "", id = 0) {
    super(type, bubbles, cancelable, text);
    this.errorID = id;
  }

  override clone(): ErrorEvent {
    return new ErrorEvent(this.type, this.bubbles, this.cancelable, this.text, this.errorID);
  }

  override toString(): string {
    return this.formatToString("ErrorEvent", "type", "bubbles", "cancelable", "eventPhase", "text");
  }
}
