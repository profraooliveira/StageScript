/**
 * Verificação real do loader: sirve a raiz do projeto, abre demo/hello no Chrome headless (DevTools),
 * clica no palco e no botão, grava capturas/hello-{1,2,3}.png e falha se houver erro no console.
 * `npm run build && node scripts/capture-hello.mjs`
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(import.meta.url), "../..");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".sts": "text/plain; charset=utf-8" };

export function serve(mounts = {}) {
  const requests = [];
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
    requests.push(path);
    const mount = Object.keys(mounts).find((m) => path.startsWith(m));
    let file = mount ? join(mounts[mount], path.slice(mount.length)) : join(root, path);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) return void res.writeHead(404).end("not found");
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  return new Promise((done) =>
    server.listen(0, "127.0.0.1", () => done({ server, requests, url: `http://127.0.0.1:${server.address().port}` })),
  );
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function browser({ width = 720, height = 460, mobile = false } = {}) {
  const profile = mkdtempSync(join(tmpdir(), "sts-chrome-"));
  const chrome = spawn(
    CHROME,
    ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run",
      "--use-angle=swiftshader", "--enable-unsafe-swiftshader", `--window-size=${width},${height + 20}`, "about:blank"],
    { stdio: "ignore" },
  );
  const portFile = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 200 && !(existsSync(portFile) && readFileSync(portFile, "utf8").includes("\n")); i++) await sleep(50);
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const socket = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((done) => (socket.onopen = done));

  let id = 0;
  const waiting = new Map();
  const logs = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) return waiting.get(message.id)?.(message);
    const p = message.params;
    if (message.method === "Runtime.consoleAPICalled") {
      logs.push({ level: p.type, text: p.args.map((a) => a.value ?? a.description).join(" ") });
    } else if (message.method === "Runtime.exceptionThrown") {
      logs.push({ level: "error", text: p.exceptionDetails.exception?.description ?? p.exceptionDetails.text });
    } else if (message.method === "Log.entryAdded") {
      logs.push({ level: p.entry.level, text: `${p.entry.text} ${p.entry.url ?? ""}` });
    }
  };
  const send = (method, params = {}) =>
    new Promise((done, reject) => {
      waiting.set(++id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : done(m.result)));
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  for (const domain of ["Runtime", "Log", "Page"]) await send(`${domain}.enable`);
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
  return {
    logs,
    evaluate,
    errors: () => logs.filter((l) => l.level === "error").map((l) => l.text),
    // os logs valem para a sessão inteira: reabrir a página não esconde erros anteriores
    async open(url) {
      await send("Page.navigate", { url });
    },
    async until(expression, ms = 30000) {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
        if (await evaluate(expression).catch(() => false)) return;
      }
      throw new Error(`tempo esgotado: ${expression}\n${JSON.stringify(logs, null, 1)}`);
    },
    async click(x, y) {
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
        await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      }
      await sleep(150);
    },
    async move(x, y) {
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    },
    async drag(from, to, steps = 12) {
      const [x, y] = from;
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
      for (let i = 1; i <= steps; i++) {
        const at = { x: x + ((to[0] - x) * i) / steps, y: y + ((to[1] - y) * i) / steps };
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...at, button: "left", buttons: 1 });
        await sleep(30);
      }
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: to[0], y: to[1], button: "left", clickCount: 1 });
    },
    /** Um dedo: toca em `from` e, com `to`, arrasta até lá. Exige `mobile`. */
    async touch(from, to = from, steps = 8) {
      const point = (x, y) => ({ type: "touchMove", touchPoints: [{ x, y, id: 1 }] });
      await send("Input.dispatchTouchEvent", { ...point(...from), type: "touchStart" });
      for (let i = 1; i <= steps && to !== from; i++) {
        await send("Input.dispatchTouchEvent", point(from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps));
        await sleep(30);
      }
      await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await sleep(150);
    },
    async key(key, code, keyCode, ms = 0) {
      // sem nativeVirtualKeyCode: no macOS o número seria outra tecla e o headless parava de gerar quadros
      const event = { key, code, windowsVirtualKeyCode: keyCode };
      await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...event });
      await sleep(ms);
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
      await sleep(60);
    },
    async screenshot(path) {
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      mkdirSync(resolve(path, ".."), { recursive: true });
      writeFileSync(path, Buffer.from(data, "base64"));
    },
    async close() {
      socket.close();
      const exited = new Promise((done) => chrome.once("exit", done));
      chrome.kill();
      await exited;
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

async function main() {
  const { server, url, requests } = await serve();
  const page = await browser();
  const state = () =>
    page.evaluate(`(() => { const s = document.querySelector("html-stage"), m = s.stsRoot;
      return { count: m.count, x: Math.round(m.getChildAt(0).x), color: m.getChildAt(0).color.toString(16),
        label: m.getChildAt(1).text, status: document.getElementById("status").textContent,
        frameRate: s.stsStage.frameRate, panel: !!document.querySelector("[data-sts-errors]") }; })()`);
  const center = (selector) =>
    page.evaluate(`(() => { const r = document.querySelector("${selector}").getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  const capturas = join(root, "capturas");
  try {
    const started = Date.now();
    await page.open(`${url}/demo/hello/`);
    await page.until(`!!document.querySelector("html-stage")?.stsRoot && document.getElementById("status").textContent === "pronto"`);
    console.log(`pronto em ${Date.now() - started} ms`);
    await sleep(400);
    console.log("antes:", await state());
    await page.screenshot(join(capturas, "hello-1.png"));
    const stage = await center("html-stage");
    await page.click(...stage);
    await page.click(...stage);
    await sleep(300);
    const clicked = await state();
    console.log("palco clicado 2x:", clicked);
    await page.screenshot(join(capturas, "hello-2.png"));
    await page.click(...(await center("#btnReset")));
    const reset = await state();
    console.log("botão:", reset);
    await page.screenshot(join(capturas, "hello-3.png"));
    console.log("console:", page.logs);
    console.log("requisições:", requests.join(" "));
    const errors = page.errors();
    if (errors.length || clicked.count !== 2 || reset.count !== 0) throw new Error(`falhou: ${errors.join("\n")}`);
    console.log("OK: 0 erros de console");
  } finally {
    await page.close();
    server.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
