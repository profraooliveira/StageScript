import { defineError } from "../errors/AS3Error";
import { NetError } from "./NetError";

/** Resposta com status fora de 200 a 299; `body` vem interpretado quando é JSON. */
export class HttpError extends NetError {
  status: number;
  statusText: string;
  body: any;

  constructor(status: number = 0, statusText: string = "", url: string = "", method: string = "", body: any = null) {
    super(`${method} ${url}: HTTP ${status}${statusText ? " " + statusText : ""}`, "status", url, method);
    this.status = status;
    this.statusText = statusText;
    this.body = body;
  }
}
defineError(HttpError, "HttpError", "stagescript.net.HttpError");
