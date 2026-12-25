/** Cliente HTTP sobre `fetch`, com corpo e resposta tipados por `Json`. */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { ArgumentError } from "../errors/ArgumentError";
import { HttpError } from "./HttpError";
import { HttpRequest } from "./HttpRequest";
import { HttpResponse } from "./HttpResponse";
import { Json, type JsonBody, type JsonClass, type JsonOptions } from "./Json";
import { JsonError } from "./JsonError";
import { NetError } from "./NetError";
import { URLVariables } from "./URLVariables";

export interface HttpOptions extends JsonOptions {
  headers?: Record<string, string>;
  /** `null` é omitido; lista repete a chave; `Date` vira ISO 8601 */
  query?: Record<string, any>;
  /** milissegundos; 0 = sem limite (padrão) */
  timeout?: number;
  credentials?: "omit" | "same-origin" | "include";
  /** cancelamento */
  signal?: AbortSignal;
}

export type HttpTransport = (
  url: string,
  init: RequestInit,
) => Promise<Pick<Response, "status" | "statusText" | "headers" | "url" | "text">>;

export interface HttpClientOptions extends HttpOptions {
  fetch?: HttpTransport;
}

type Interceptor<T> = (value: T) => any;

/** Cabeçalhos sem diferença de maiúsculas: o último vence. */
function setHeader(headers: Record<string, string>, name: string, value: string): void {
  for (const key of Object.keys(headers)) if (key.toLowerCase() === name.toLowerCase()) delete headers[key];
  headers[name] = value;
}
const hasHeader = (headers: Record<string, string>, name: string): boolean =>
  Object.keys(headers).some((key) => key.toLowerCase() === name.toLowerCase());

function withQuery(url: string, query: Record<string, any>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== null && item !== undefined) params.append(key, item instanceof Date ? item.toISOString() : String(item));
    }
  }
  const text = params.toString();
  if (!text) return url;
  const hash = url.indexOf("#");
  const base = hash < 0 ? url : url.slice(0, hash);
  return `${base}${base.includes("?") ? "&" : "?"}${text}${hash < 0 ? "" : url.slice(hash)}`;
}

/** Corpo e, se for o caso, o `Content-Type` que o acompanha. */
function encodeBody(body: any): { data: BodyInit | null; type?: string } {
  if (body === null || body === undefined) return { data: null };
  if (body instanceof URLVariables) return { data: body.toString(), type: "application/x-www-form-urlencoded" };
  const is = (name: "FormData" | "Blob" | "URLSearchParams" | "ReadableStream"): boolean => {
    const type = (globalThis as any)[name];
    return !!type && body instanceof type;
  };
  if (typeof body === "string" || body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return { data: body as BodyInit };
  if (is("FormData") || is("Blob") || is("URLSearchParams") || is("ReadableStream")) return { data: body as BodyInit };
  return { data: Json.encode(body), type: "application/json" };
}

const isJson = (headers: Headers): boolean => /[/+]json\s*(;|$)/i.test(headers.get("content-type") ?? "");

function parseBody(response: HttpResponse): unknown {
  try {
    return JSON.parse(response.text);
  } catch (cause) {
    const error = new JsonError(
      `${response.request.method} ${response.url}: a resposta não é JSON válido: ${(cause as Error).message}`,
      "",
      "JSON",
      "String",
    );
    (error as { cause?: unknown }).cause = cause;
    throw error;
  }
}

const timedOut = (method: string, url: string, ms: number): NetError =>
  new NetError(`${method} ${url}: sem resposta em ${ms} ms`, NetError.TIMEOUT, url, method);

/** Vencido, o chamador já recebeu o erro: um `resend()` atrasado não pode mais enviar. */
interface Deadline {
  expired: boolean;
}

/** Rejeita com `error()` se `work` não terminar em `ms` (0 = sem limite). */
async function within<T>(work: Promise<T>, ms: number, error: () => Error): Promise<T> {
  if (!(ms > 0)) return work;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(error()), ms)));
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

export class HttpClient {
  private _base: string;
  private _options: HttpClientOptions;
  private _requestInterceptors: Interceptor<HttpRequest>[] = [];
  private _responseInterceptors: Interceptor<HttpResponse>[] = [];

  constructor(baseUrl: string = "", options: HttpClientOptions = {}) {
    this._base = baseUrl;
    this._options = options;
  }

  get<T>(url: string, type: JsonClass<T>, options?: HttpOptions): Promise<T>;
  get(url: string, options?: HttpOptions): Promise<any>;
  get(url: string, a?: any, b?: HttpOptions): Promise<any> {
    return this._simple("GET", url, a, b);
  }

  getList<T>(url: string, type: JsonClass<T>, options?: HttpOptions): Promise<T[]> {
    return this._send("GET", url, null, type, options, true);
  }

  post<T>(url: string, body: JsonBody, type: JsonClass<T>, options?: HttpOptions): Promise<T>;
  post(url: string, body?: JsonBody, options?: HttpOptions): Promise<any>;
  post(url: string, body?: any, a?: any, b?: HttpOptions): Promise<any> {
    return this._withBody("POST", url, body, a, b);
  }

  put<T>(url: string, body: JsonBody, type: JsonClass<T>, options?: HttpOptions): Promise<T>;
  put(url: string, body?: JsonBody, options?: HttpOptions): Promise<any>;
  put(url: string, body?: any, a?: any, b?: HttpOptions): Promise<any> {
    return this._withBody("PUT", url, body, a, b);
  }

  patch<T>(url: string, body: JsonBody, type: JsonClass<T>, options?: HttpOptions): Promise<T>;
  patch(url: string, body?: JsonBody, options?: HttpOptions): Promise<any>;
  patch(url: string, body?: any, a?: any, b?: HttpOptions): Promise<any> {
    return this._withBody("PATCH", url, body, a, b);
  }

  delete<T>(url: string, type: JsonClass<T>, options?: HttpOptions): Promise<T>;
  delete(url: string, options?: HttpOptions): Promise<any>;
  delete(url: string, a?: any, b?: HttpOptions): Promise<any> {
    return this._simple("DELETE", url, a, b);
  }

  addRequestInterceptor(fn: (request: HttpRequest) => any): void {
    this._requestInterceptors.push(fn);
  }

  addResponseInterceptor(fn: (response: HttpResponse) => any): void {
    this._responseInterceptors.push(fn);
  }

  private _simple(method: string, url: string, a: any, b?: HttpOptions): Promise<any> {
    return typeof a === "function" ? this._send(method, url, null, a, b) : this._send(method, url, null, null, a);
  }

  private _withBody(method: string, url: string, body: any, a: any, b?: HttpOptions): Promise<any> {
    return typeof a === "function" ? this._send(method, url, body, a, b) : this._send(method, url, body, null, a);
  }

  private _url(path: string): string {
    if (!this._base) return path;
    // uma URL vinda de dados não pode levar os cabeçalhos de autenticação para outro servidor
    if (/[\x00-\x1f]/.test(path) || /^\s*([a-z][a-z0-9+.-]*:|[\\/]{2})/i.test(path)) {
      throw new ArgumentError(`HttpClient com baseUrl só aceita caminhos relativos, veio "${path}"`);
    }
    if (!path || path[0] === "?" || path[0] === "#") return this._base + path;
    return `${this._base.replace(/\/+$/, "")}/${path.replace(/^[\\/]+/, "")}`;
  }

  private async _send(
    method: string,
    path: string,
    body: any,
    type: JsonClass<any> | null,
    call: HttpOptions = {},
    list = false,
  ): Promise<any> {
    const options: HttpClientOptions = { ...this._options, ...call };
    const headers: Record<string, string> = {};
    for (const source of [this._options.headers, call.headers]) {
      for (const [name, value] of Object.entries(source ?? {})) setHeader(headers, name, value);
    }
    const url = this._url(path);
    const deadline: Deadline = { expired: false };

    const prepare = (attempt: number): HttpRequest => {
      const request = new HttpRequest();
      request.method = method;
      request.url = url;
      request.headers = { ...headers };
      request.query = { ...this._options.query, ...call.query };
      request.body = body ?? null;
      request.timeout = options.timeout ?? 0;
      request.credentials = options.credentials ?? null;
      request.signal = options.signal ?? null;
      request.attempt = attempt;
      request._resend = () => this._exchange(prepare(request.attempt + 1), deadline);
      return request;
    };

    let response = await this._exchange(prepare(1), deadline);
    if (this._responseInterceptors.length) response = await this._intercept(response, deadline);

    const { request } = response;
    if (!response.ok) {
      let parsed: unknown = response.text;
      if (isJson(response.headers)) {
        try {
          parsed = JSON.parse(response.text);
        } catch {
          // corpo de erro malformado: fica o texto
        }
      }
      throw new HttpError(response.status, response.statusText, response.url, request.method, parsed);
    }
    if (response.status === 204) return null;
    if (!type) return isJson(response.headers) && response.text ? parseBody(response) : response.text;
    const data = parseBody(response);
    // um texto JSON na raiz não deve ser interpretado duas vezes
    const value = typeof data === "string" ? JSON.stringify(data) : data;
    return list ? Json.decodeList(value, type, options) : Json.decode(value, type, options);
  }

  /** Interceptadores de resposta, com um prazo próprio do mesmo tamanho (inclui um `resend()` feito neles). */
  private _intercept(initial: HttpResponse, deadline: Deadline): Promise<HttpResponse> {
    const { method, url, timeout } = initial.request;
    const run = async (): Promise<HttpResponse> => {
      let response = initial;
      for (const interceptor of this._responseInterceptors) response = (await interceptor(response)) ?? response;
      return response;
    };
    return within(run(), timeout, () => {
      deadline.expired = true;
      return timedOut(method, url, timeout);
    });
  }

  /** Interceptadores de requisição e transporte: uma tentativa. */
  private async _exchange(initial: HttpRequest, deadline: Deadline): Promise<HttpResponse> {
    const started = Date.now();
    const intercept = async (): Promise<HttpRequest> => {
      let request = initial;
      for (const interceptor of this._requestInterceptors) request = (await interceptor(request)) ?? request;
      return request;
    };
    const request = this._requestInterceptors.length
      ? await within(intercept(), initial.timeout, () => timedOut(initial.method, initial.url, initial.timeout))
      : initial;

    const headers = { ...request.headers };
    const encoded = encodeBody(request.body);
    if (encoded.type && !hasHeader(headers, "content-type")) headers["Content-Type"] = encoded.type;
    const url = withQuery(request.url, request.query);
    const { method, signal, timeout } = request;
    const fail = (kind: string, detail: string, cause?: unknown): NetError =>
      new NetError(`${method} ${url}: ${detail}`, kind, url, method, cause);
    if (signal?.aborted) throw fail(NetError.CANCELED, "cancelado", signal.reason);
    // conferido depois dos interceptadores: o prazo pode vencer enquanto eles rodam
    if (deadline.expired) throw timedOut(method, url, timeout);

    const abort = new AbortController();
    let stop: (error: NetError) => void = () => {};
    // vale mesmo para um transporte que ignore o `signal`
    const stopped = new Promise<never>((_, reject) => {
      stop = (error) => {
        reject(error);
        abort.abort();
      };
    });
    const cancel = (): void => stop(fail(NetError.CANCELED, "cancelado", signal!.reason));
    signal?.addEventListener("abort", cancel);
    // o prazo é da tentativa: o que os interceptadores gastaram sai do que resta ao transporte
    const left = Math.max(0, timeout - (Date.now() - started));
    const timer = timeout > 0 ? setTimeout(() => stop(timedOut(method, url, timeout)), left) : null;

    const transport: HttpTransport = this._options.fetch ?? ((input, init) => fetch(input, init));
    const exchange = async (): Promise<HttpResponse> => {
      try {
        const init: RequestInit = { method, headers, body: encoded.data, signal: abort.signal };
        if (request.credentials) init.credentials = request.credentials;
        const raw = await transport(url, init);
        const text = await raw.text();
        return new HttpResponse(raw.status, raw.statusText, raw.headers, raw.url || url, text, request);
      } catch (cause) {
        throw fail(NetError.NETWORK, `falha de rede: ${(cause as Error)?.message ?? cause}`, cause);
      }
    };
    try {
      return await Promise.race([stopped, exchange()]);
    } finally {
      if (timer !== null) clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
  }
}
