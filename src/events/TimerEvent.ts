import { Event } from "./Event";

export class TimerEvent extends Event {
  static readonly TIMER = "timer";
  static readonly TIMER_COMPLETE = "timerComplete";

  updateAfterEvent(): void {}

  override clone(): TimerEvent {
    return new TimerEvent(this.type, this.bubbles, this.cancelable);
  }

  override toString(): string {
    return this.formatToString("TimerEvent", "type", "bubbles", "cancelable", "eventPhase");
  }
}
