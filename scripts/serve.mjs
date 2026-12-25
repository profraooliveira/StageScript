#!/usr/bin/env node
// Servidor de arquivos estáticos para abrir as demos e os seus projetos no navegador.
// Uso: npm run server [-- --port 8080] [-- --root pasta]
// O loader busca os `.sts` com `fetch`, que não funciona em `file://`; por isso a pasta é servida por HTTP.
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] !== undefined ? args[at + 1] : fallback;
};
const port = Number(option("--port", process.env.PORT ?? "8080"));
const root = resolve(option("--root", "."));

if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`Porta inválida: ${option("--port", process.env.PORT)}`);
  process.exit(1);
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".sts": "text/plain; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".hdr": "application/octet-stream",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".wasm": "application/wasm",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

function send(response, status, text) {
  response.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
  response.end(text);
}

const inside = (folder, path) => path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);

/** Um site de fora pode apontar um nome próprio para 127.0.0.1: só atende quem pede por esta máquina. */
function isLocalHost(host = "") {
  const { port: actual } = server.address();
  return ["localhost", "127.0.0.1"].some((name) => host.toLowerCase() === `${name}:${actual}` || (actual === 80 && host === name));
}

const server = createServer(async (request, response) => {
  if (!isLocalHost(request.headers.host)) return send(response, 403, "Abra pelo endereço localhost ou 127.0.0.1");
  if (request.method !== "GET" && request.method !== "HEAD") return send(response, 405, "Método não permitido");
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
  } catch {
    return send(response, 400, "Endereço inválido");
  }
  let file = resolve(join(root, pathname));
  // nada fora da pasta servida
  if (!inside(root, file)) return send(response, 403, "Fora da pasta servida");
  try {
    let info = await stat(file);
    if (info.isDirectory()) {
      if (!pathname.endsWith("/")) {
        response.writeHead(301, { location: pathname + "/" });
        return response.end();
      }
      file = join(file, "index.html");
      info = await stat(file);
    }
    // um link simbólico dentro da pasta não dá acesso ao que está fora dela
    if (!inside(await realpath(root), await realpath(file))) return send(response, 403, "Fora da pasta servida");
    response.writeHead(200, {
      "content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
      "content-length": info.size,
      // sempre a versão do disco: você edita o `.sts` e recarrega a página
      "cache-control": "no-store",
    });
    if (request.method === "HEAD") return response.end();
    createReadStream(file).on("error", () => response.destroy()).pipe(response);
  } catch {
    // o navegador pede o ícone sozinho: sem um na pasta, responde vazio em vez de erro no console
    if (pathname === "/favicon.ico") {
      response.writeHead(204);
      return response.end();
    }
    send(response, 404, `Não encontrado: ${pathname}`);
  }
});

server.on("error", (error) => {
  console.error(error.code === "EADDRINUSE" ? `A porta ${port} já está em uso. Tente: npm run server -- --port 8081` : error.message);
  process.exit(1);
});

// só nesta máquina: é um servidor de desenvolvimento
server.listen(port, "127.0.0.1", () => {
  console.log(`StageScript: servindo ${root}`);
  console.log(`Abra http://localhost:${server.address().port}/`);
});
