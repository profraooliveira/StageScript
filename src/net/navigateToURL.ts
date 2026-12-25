import type { URLRequest } from "./URLRequest";

export function navigateToURL(request: URLRequest, window: string | null = null): void {
  const data = request.data == null ? "" : String(request.data);
  const url = data ? request.url + (request.url.includes("?") ? "&" : "?") + data : request.url;
  if (typeof globalThis.window !== "undefined") globalThis.window.open(url, window ?? "_blank");
}
