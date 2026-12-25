import { AS3Error, defineError } from "../errors/AS3Error";

/** Falha de `Json.decode`/`Json.encode`, com o caminho do valor (`pedidos[2].total`). */
export class JsonError extends AS3Error {
  path: string;
  expected: string;
  received: string;

  constructor(message: string = "", path: string = "", expected: string = "", received: string = "") {
    super(message);
    this.path = path;
    this.expected = expected;
    this.received = received;
  }
}
defineError(JsonError, "JsonError", "stagescript.net.JsonError");
