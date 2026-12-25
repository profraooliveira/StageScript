import { EventDispatcher } from "../events/EventDispatcher";
import { TimerEvent } from "../events/TimerEvent";

export class Timer extends EventDispatcher {
  private _delay: number;
  private _repeatCount: number;
  private _currentCount = 0;
  private _handle: ReturnType<typeof setInterval> | null = null;

  constructor(delay: number, repeatCount = 0) {
    super();
    Timer._checkDelay(delay);
    this._delay = delay;
    this._repeatCount = repeatCount | 0;
  }

  private static _checkDelay(delay: number): void {
    if (!(delay >= 0 && Number.isFinite(delay))) throw new RangeError("delay deve ser um número finito não negativo.");
  }

  get delay(): number { return this._delay; }
  set delay(value: number) {
    Timer._checkDelay(value);
    this._delay = value;
    if (this.running) { this.stop(); this.start(); }
  }

  get repeatCount(): number { return this._repeatCount; }
  set repeatCount(value: number) {
    this._repeatCount = value | 0;
    if (this._repeatCount > 0 && this._currentCount >= this._repeatCount) this.stop();
  }

  get currentCount(): number { return this._currentCount; }
  get running(): boolean { return this._handle !== null; }

  start(): void {
    if (!this.running) this._handle = setInterval(() => this._fire(), this._delay);
  }

  stop(): void {
    if (this._handle === null) return;
    clearInterval(this._handle);
    this._handle = null;
  }

  reset(): void {
    this.stop();
    this._currentCount = 0;
  }

  private _fire(): void {
    this._currentCount++;
    this.dispatchEvent(new TimerEvent(TimerEvent.TIMER));
    if (this._repeatCount > 0 && this._currentCount >= this._repeatCount) {
      this.stop();
      this.dispatchEvent(new TimerEvent(TimerEvent.TIMER_COMPLETE));
    }
  }
}
