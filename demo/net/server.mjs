// Servidor local do demo (HTTP e WebSocket), só para teste. Antes: `npm run build` na raiz.
// Depois: `node demo/net/server.mjs` e abra o endereço mostrado.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const root = fileURLToPath(new URL("../../", import.meta.url));
const port = Number(process.env.PORT ?? 8123);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".sts": "text/plain; charset=utf-8" };
const produtos = [
  { id: 1, nome: "Caneta", preco: 2.5 },
  { id: 2, nome: "Caderno", preco: 18 },
];
let pedidos = 0;

const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://local").pathname;
  const json = (status, value) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(value));
  };
  if (path === "/api/produtos") return json(200, produtos);
  if (path === "/api/pedidos" && request.method === "POST") {
    let body = "";
    for await (const chunk of request) body += chunk;
    try {
      return json(201, { id: ++pedidos, created_at: new Date().toISOString(), produtos: JSON.parse(body).produtos });
    } catch {
      return json(400, { motivo: "corpo inválido" });
    }
  }
  if (path.startsWith("/api/")) return json(404, { motivo: "não existe" });

  // só o demo e o build são servidos
  const file = normalize(join(root, path === "/" ? "demo/net/index.html" : path.endsWith("/") ? `${path}index.html` : path));
  if (![join(root, "demo", "net") + sep, join(root, "dist") + sep].some((folder) => file.startsWith(folder))) {
    return response.writeHead(404).end();
  }
  if (path === "/") return response.writeHead(302, { location: "/demo/net/" }).end();
  try {
    const content = await readFile(file);
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    response.end(content);
  } catch {
    response.writeHead(404).end();
  }
});

const sockets = new WebSocketServer({ server, path: "/tempo-real" });
sockets.on("connection", (socket) => {
  socket.on("message", (raw) => {
    let message;
    try {
      message = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (message.type === "ping") socket.send(JSON.stringify({ type: "pong" }));
    if (message.type === "derrubar") socket.terminate();
    if (message.type === "mensagem") for (const other of sockets.clients) other.send(String(raw));
  });
});

server.listen(port, "127.0.0.1", () => console.log(`demo em http://127.0.0.1:${server.address().port}/demo/net/`));
