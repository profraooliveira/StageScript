import type { HttpResponse } from "./HttpResponse";

/** A requisição que os interceptadores recebem, antes de o corpo ser codificado. */
export class HttpRequest {
  method = "GET";
  /** endereço completo, ainda sem os parâmetros de `query` */
  url = "";
  headers: Record<string, string> = {};
  query: Record<string, any> = {};
  body: any = null;
  timeout = 0;
  credentials: "omit" | "same-origin" | "include" | null = null;
  signal: AbortSignal | null = null;
  /** 1 na primeira tentativa; cresce a cada `resend()` */
  attempt = 1;
  /** @internal */
  _resend: () => Promise<HttpResponse> = () => Promise.reject(new Error("requisição sem cliente"));

  /** Envia de novo: repete os interceptadores de requisição, não os de resposta. */
  resend(): Promise<HttpResponse> {
    return this._resend();
  }
}
