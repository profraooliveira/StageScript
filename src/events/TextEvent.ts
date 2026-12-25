import { Event } from "./Event";

export class TextEvent extends Event {
  static readonly LINK = "link";
  static readonly TEXT_INPUT = "textInput";

  text: string;

  constructor(type: string, bubbles = false, cancelable = false, text = "") {
    super(type, bubbles, cancelable);
    this.text = text;
  }

  override clone(): TextEvent {
    return new TextEvent(this.type, this.bubbles, this.cancelable, this.text);
  }

  override toString(): string {
    return this.formatToString("TextEvent", "type", "bubbles", "cancelable", "eventPhase", "text");
  }
}
