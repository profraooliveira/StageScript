import { AS3Error, defineError } from "../errors/AS3Error";

export class RealtimeError extends AS3Error {
  static readonly TIMEOUT: string = "timeout";
  /** cliente fechado, ou fora de `OPEN` sem fila */
  static readonly CLOSED: string = "fechado";
  static readonly QUEUE_FULL: string = "fila";
  /** a conexão caiu, ou não chegou a abrir */
  static readonly DROPPED: string = "queda";
  /** o servidor respondeu com erro; o que ele mandou fica em `data` */
  static readonly REMOTE: string = "servidor";

  kind: string;
  data: any;

  constructor(message: string = "", kind: string = "fechado", data: any = null) {
    super(message);
    this.kind = kind;
    this.data = data;
  }
}
defineError(RealtimeError, "RealtimeError", "stagescript.net.RealtimeError");
