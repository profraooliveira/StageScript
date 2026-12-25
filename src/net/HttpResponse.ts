import type { HttpRequest } from "./HttpRequest";

/** A resposta que os interceptadores recebem, antes do exame de status. */
export class HttpResponse {
  status: number;
  statusText: string;
  headers: Headers;
  url: string;
  /** corpo como texto */
  text: string;
  request: HttpRequest;

  constructor(status: number, statusText: string, headers: Headers, url: string, text: string, request: HttpRequest) {
    this.status = status;
    this.statusText = statusText;
    this.headers = headers;
    this.url = url;
    this.text = text;
    this.request = request;
  }

  get ok(): boolean {
    return this.status >= 200 && this.status < 300;
  }
}
