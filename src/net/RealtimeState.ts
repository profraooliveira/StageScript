/** Valores de `IRealtimeClient.state`. */
export class RealtimeState {
  static readonly CLOSED: string = "closed";
  static readonly CONNECTING: string = "connecting";
  static readonly OPEN: string = "open";
  static readonly RECONNECTING: string = "reconnecting";
}
