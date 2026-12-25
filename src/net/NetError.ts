import { AS3Error, defineError } from "../errors/AS3Error";

/** Requisição que não se completou: tempo limite, cancelamento ou falha de rede. */
export class NetError extends AS3Error {
  static readonly TIMEOUT: string = "timeout";
  static readonly CANCELED: string = "cancelado";
  static readonly NETWORK: string = "rede";

  kind: string;
  url: string;
  method: string;
  override cause?: unknown;

  constructor(message: string = "", kind: string = "rede", url: string = "", method: string = "", cause?: unknown) {
    super(message);
    this.kind = kind;
    this.url = url;
    this.method = method;
    this.cause = cause;
  }
}
defineError(NetError, "NetError", "stagescript.net.NetError");
