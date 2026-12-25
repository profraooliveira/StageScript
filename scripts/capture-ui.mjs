/**
 * Verificação real de demo/ui (biblioteca de web components usada a partir de `.sts`): abre a página no
 * Chrome headless, digita o nome, escolhe a moral, abre e fecha a gaveta com cliques de verdade, grava
 * capturas/ui-{1,2}.png e falha se houver erro no console. Precisa de rede (CDN).
 * `npm run build && node scripts/capture-ui.mjs`
 */
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { browser, serve } from "./capture-hello.mjs";

const root = resolve(fileURLToPath(import.meta.url), "../..");
const capturas = join(root, "capturas");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const { server, url } = await serve();
const page = await browser();
const state = () =>
  page.evaluate(`(() => { const $ = (id) => document.getElementById(id);
    return { status: $("status").textContent, rating: $("mood").value, moral: $("moralTexto").textContent,
      drawerOpen: $("mochila").open, label: $("mochila").label, content: $("conteudo").textContent,
      toast: document.querySelector(".sl-toast-stack sl-alert")?.textContent.trim() ?? null,
      panel: !!document.querySelector("[data-sts-errors]") }; })()`);
const box = (selector) =>
  page.evaluate(`(() => { const r = document.querySelector("${selector}").getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
const clickOn = async (selector, fraction = 0.5) => {
  const r = await box(selector);
  await page.click(r.x + r.w * fraction, r.y + r.h / 2);
};
const expect = (ok, what) => {
  if (!ok) throw new Error(`falhou: ${what}\n${JSON.stringify(page.logs, null, 1)}`);
};

try {
  await page.open(`${url}/demo/ui/`);
  await page.until(`document.getElementById("status")?.textContent === "pronto"`);
  await sleep(500);
  const ready = await state();
  console.log("pronto:", ready);
  expect(ready.rating === 3 && ready.moral === "firme", "escrever propriedade / classe própria");

  // digitação no <input> interno do sl-input: dispara o sl-input da biblioteca
  await page.evaluate(`(document.getElementById("nome").focus(), document.execCommand("insertText", false, "capitao pixel"))`);
  await clickOn("#mood", 0.9);
  await sleep(300);
  const filled = await state();
  console.log("preenchido:", filled);
  expect(filled.label === "Mochila de Capitao Pixel", "evento sl-input + lodash + escrita de propriedade");
  expect(filled.rating === 5 && filled.moral === "imbatível", "evento sl-change");

  await clickOn("#abrir");
  await page.until(`document.getElementById("status").textContent === "mochila aberta (1x)"`);
  await sleep(400);
  const open = await state();
  console.log("gaveta:", open);
  expect(open.drawerOpen && open.content === "Capitao Pixel leva 5 poções.", "chamada de método show()");
  await page.screenshot(join(capturas, "ui-1.png"));

  await clickOn("#fechar");
  await page.until(`!!document.querySelector(".sl-toast-stack sl-alert")`);
  await sleep(800);
  const closed = await state();
  console.log("fechada:", closed);
  expect(!closed.drawerOpen && closed.toast === "Capitao Pixel fechou a mochila.", "hide() + Html.map + toast()");
  await page.screenshot(join(capturas, "ui-2.png"));

  console.log("console:", page.logs);
  expect(!page.errors().length && !closed.panel, page.errors().join("\n"));
  console.log("OK: 0 erros de console");
} finally {
  await page.close();
  server.close();
}
