/**
 * Confere `pages/` como o GitHub Pages a serve, numa subpasta, no Chrome headless: cada página
 * precisa desenhar alguma coisa sem erro no console, no computador e no celular (em pé e deitado),
 * sem rolagem horizontal e com o palco ocupando a largura útil. No celular, nenhum texto (do HTML ou
 * de um `TextField` no palco) pode ficar abaixo de 12 px na tela nem falar em mouse ou teclado.
 * Com `--capturas`, grava `docs/img/`.
 * `npm run build && npm run pages && node scripts/check-pages.mjs`
 */
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "./capture-hello.mjs";

const root = resolve(fileURLToPath(import.meta.url), "../..");
const pages = join(root, "pages");
const BASE = "/StageScript/";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json",
  ".css": "text/css", ".sts": "text/plain; charset=utf-8", ".png": "image/png", ".txt": "text/plain; charset=utf-8" };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const shots = process.argv.includes("--capturas");

const missing = [];
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let file = path.startsWith(BASE) ? join(pages, path.slice(BASE.length)) : "";
  if (file && file !== pages && !file.startsWith(pages + sep) && file !== pages + sep) file = "";
  if (file && existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!file || !existsSync(file)) {
    missing.push(path);
    return void res.writeHead(404).end();
  }
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = `http://127.0.0.1:${server.address().port}${BASE}`;

const stageReady = `!!document.querySelector("html-stage")?.stsRoot`;
const LIST = [
  { path: "", ready: `document.images.length > 0 && [...document.images].every((i) => i.complete)`, size: [1000, 900] },
  { path: "demo/hello/", ready: `${stageReady} && document.getElementById("status").textContent === "pronto"`, size: [690, 460], shot: "palco-painel.png" },
  { path: "demo/hello/roteiro.html", ready: stageReady },
  { path: "demo/game/", ready: stageReady, size: [690, 560], shot: "jogo.png" },
  { path: "demo/cube3d/", ready: stageReady },
  { path: "demo/cube3d/roteiro.html", ready: stageReady },
  { path: "demo/scene3d/", ready: stageReady, size: [850, 630], shot: "cena3d.png" },
  { path: "demo/ui/", ready: `!["", "carregando…"].includes(document.getElementById("status").textContent)` },
  { path: "demo/react/", ready: `document.getElementById("app").childElementCount > 0 && !!document.querySelector("canvas")` },
];

const PHONES = [{ name: "em-pe", width: 390, height: 844 }, { name: "deitado", width: 844, height: 390 }];

/** O que está errado no encaixe da página na tela (vazio = certo). */
const layout = `(() => {
  const wide = document.documentElement.scrollWidth, out = [];
  if (wide > innerWidth) out.push("rolagem horizontal: " + wide + " > " + innerWidth);
  for (const canvas of document.querySelectorAll("canvas:not([data-stage3d])")) {
    const box = canvas.getBoundingClientRect(), stage = canvas.closest("html-stage");
    const ratio = stage ? stage.getAttribute("width") / stage.getAttribute("height") : 480 / 200;
    const natural = stage ? Number(stage.getAttribute("width")) : 480;
    const expected = Math.min(natural, document.body.clientWidth, stage ? (innerHeight - 56) * ratio : Infinity);
    if (box.right > innerWidth + 1 || box.width < expected * 0.9) out.push("palco com " + box.width + " px; esperado " + expected);
    if (Math.abs(box.width / box.height - ratio) > 0.02) out.push("proporção " + box.width + "x" + box.height);
  }
  return out;
})()`;

/** Texto pequeno demais ou que fala em mouse/teclado numa tela de toque. Vê o HTML e os `TextField`. */
const legible = `(() => {
  const out = [], texts = [];
  const check = (text, size, where) => {
    texts.push(text);
    if (size < 11.95) out.push(where + " com " + size.toFixed(1) + " px: " + text.trim().slice(0, 40));
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode()); ) {
    const element = node.parentElement;
    if (!node.textContent.trim() || /^(SCRIPT|STYLE)$/.test(element.tagName) || !element.getClientRects().length) continue;
    check(node.textContent, parseFloat(getComputedStyle(element).fontSize), "texto HTML");
  }
  for (const stage of document.querySelectorAll("html-stage")) {
    const canvas = stage.querySelector("canvas:not([data-stage3d])");
    const scale = canvas.getBoundingClientRect().width / stage.getAttribute("width");
    const visit = (object) => {
      if (!object.visible) return;
      if (object.defaultTextFormat && object.text) check(object.text, object.defaultTextFormat.size * scale, "texto no palco");
      for (let i = 0; i < (object.numChildren ?? 0); i++) visit(object.getChildAt(i));
    };
    visit(stage.stsRoot.stage);
  }
  const words = texts.join(" ").match(/\\b(mouse|teclado|setas|enter|clique|roda para|P para|P pausa)\\b/gi);
  if (words) out.push("fala em mouse ou teclado na tela de toque: " + words.join(", "));
  return out;
})()`;

/** Comportamentos próprios de uma página, conferidos depois de carregada. */
const PROBES = {
  "": `[...document.images].filter((i) => Math.abs(i.clientWidth / i.clientHeight - i.naturalWidth / i.naturalHeight) > 0.02)
    .map((i) => "imagem cortada: " + i.getAttribute("src"))`,
  "demo/ui/": `new Promise((done) => {
    document.getElementById("abrir").click();
    setTimeout(() => {
      const text = document.getElementById("conteudo").textContent;
      done(/^herói sem nome /i.test(text) ? [] : ["nome do herói sem acento: " + text]);
    }, 500);
  })`,
};

/** Prepara a tela da captura: cliques no palco ou alguns segundos de jogo. */
async function act(page, path) {
  if (path === "demo/hello/") {
    await page.click(344, 200);
    await page.click(344, 200);
    await sleep(700);
  } else if (path === "demo/game/") {
    await page.click(344, 224);
    await page.until(`document.querySelector("html-stage").stsRoot.state === "playing"`);
    for (const end = Date.now() + 40000; Date.now() < end; await sleep(30)) {
      const s = await page.evaluate(`(() => { const m = document.querySelector("html-stage").stsRoot;
        const list = Array.from(m.entities).filter((e) => e.constructor.name === "Crystal" && e.y < 370).sort((a, b) => b.y - a.y);
        return { x: list.length ? list[0].x : null, score: m.score, lives: m.lives, count: Array.from(m.entities).filter((e) => e.y > 40 && e.y < 360).length }; })()`);
      if (s.x !== null) await page.move(24 + s.x, 384);
      // pontos no placar, objetos na tela e partida em andamento
      if ((s.score >= 20 && s.count >= 4) || s.lives === 1) break;
    }
  } else await sleep(1500);
}

let failed = 0;
try {
  const runs = LIST.flatMap((item) => [
    // `size` é o recorte das imagens de `docs/img/`; a conferência comum usa a tela de computador
    { ...item, width: (shots && item.size?.[0]) || 1280, height: (shots && item.size?.[1]) || 800 },
    ...PHONES.map((phone) => ({ ...item, ...phone, size: undefined, shot: undefined, phone: phone.name })),
  ]);
  for (const item of runs) {
    const { width, height, phone } = item;
    const label = `${BASE}${item.path} ${width}x${height}`;
    const page = await browser({ width, height, mobile: !!phone });
    try {
      missing.length = 0;
      await page.open(url + item.path);
      await page.until(item.ready, 60000);
      await sleep(800);
      if (shots && item.shot) {
        await page.evaluate(`document.querySelector(".voltar")?.remove()`);
        await act(page, item.path);
      }
      const tmp = join(root, "capturas", `pages-${item.path.replace(/\W+/g, "-") || "inicio"}${phone ? `-${phone}` : ""}.png`);
      await page.screenshot(tmp);
      // "desenhou": a tela tem bem mais que o fundo liso
      const colors = await page.evaluate(`(async () => {
        const image = await createImageBitmap(await (await fetch("data:image/png;base64,${readFileSync(tmp).toString("base64")}")).blob());
        const canvas = new OffscreenCanvas(image.width, image.height), ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0);
        const data = ctx.getImageData(0, 0, image.width, image.height).data, seen = new Set();
        for (let i = 0; i < data.length; i += 16) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
        return seen.size;
      })()`);
      if (shots && item.shot) await page.screenshot(join(root, "docs/img", item.shot));
      const found = await page.evaluate(layout);
      // o índice só descreve as demos: a regra de texto vale para elas
      if (phone && item.path) found.push(...(await page.evaluate(legible)));
      if (PROBES[item.path]) found.push(...(await page.evaluate(PROBES[item.path])));
      const errors = [...page.errors(), ...missing.map((m) => `404 ${m}`), ...found];
      const ok = !errors.length && colors > 10;
      if (!ok) failed++;
      console.log(`${ok ? "OK " : "ERRO"} ${label} (${colors} cores, ${errors.length} erros)`);
      for (const e of errors) console.log("   ", e);
    } catch (error) {
      failed++;
      console.log(`ERRO ${label}: ${error.message}`);
    } finally {
      await page.close();
    }
  }
} finally {
  server.close();
}
console.log(failed ? `${failed} página(s) com problema` : "todas as páginas sem erros de console e sem rolagem horizontal");
process.exitCode = failed ? 1 : 0;
