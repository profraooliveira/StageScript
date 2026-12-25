/** Bytes de uma URL `data:`. */
export function decodeDataUri(uri: string): Uint8Array {
  const comma = uri.indexOf(",");
  if (comma < 0) throw new Error("data URI inválida");
  const body = uri.slice(comma + 1);
  if (!/;base64$/i.test(uri.slice(0, comma))) return new TextEncoder().encode(decodeURIComponent(body));
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
}

/** Resolve `uri` em relação ao arquivo que a referencia. */
export function resolveURL(base: string, uri: string): string {
  if (/^([a-z][a-z0-9+.-]*:|\/)/i.test(uri)) return uri;
  const path = base.replace(/[?#].*$/, "");
  return path.slice(0, path.lastIndexOf("/") + 1) + uri;
}

/** Baixa um arquivo, informando o andamento. `total` é 0 quando o servidor não diz o tamanho. */
export async function fetchResource(url: string, progress: (loaded: number, total: number) => void): Promise<Uint8Array> {
  if (url.startsWith("data:")) return decodeDataUri(url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} em ${url}`);
  const total = Number(response.headers?.get("content-length")) || 0;
  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    progress(bytes.length, total || bytes.length);
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    progress(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
