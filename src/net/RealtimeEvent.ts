import { Event } from "../events/Event";

export class RealtimeEvent extends Event {
  static override readonly OPEN = "open";
  static override readonly CLOSE = "close";
  static readonly ERROR: string = "error";
  static readonly RECONNECTING: string = "reconnecting";
  static readonly RECONNECTED: string = "reconnected";

  /** causa da falha, quando há uma */
  error: any;
  /** número da tentativa de reconexão */
  attempt: number;
  /** espera, em milissegundos, antes dela */
  delay: number;

  constructor(type: string, error: any = null, attempt: number = 0, delay: number = 0) {
    super(type);
    this.error = error;
    this.attempt = attempt;
    this.delay = delay;
  }

  override clone(): RealtimeEvent {
    return new RealtimeEvent(this.type, this.error, this.attempt, this.delay);
  }
}
