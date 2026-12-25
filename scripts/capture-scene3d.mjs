/**
 * Verificação real do demo/scene3d (cena 3D de alto nível, WebGL por SwiftShader): espera `sts-ready`,
 * grava capturas/scene3d-1.png e falha com erro no console.
 * `npm run build && node scripts/capture-scene3d.mjs`
 */
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { browser, serve } from "./capture-hello.mjs";

const capturas = resolve(fileURLToPath(import.meta.url), "../../capturas");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const check = (ok, message) => {
  if (!ok) throw new Error(`falhou: ${message}`);
};

const { server, url } = await serve();
const page = await browser({ width: 860, height: 600 });
try {
  await page.open(`${url}/demo/scene3d/`);
  // `sts-ready` sobe do palco até o document; `stsRoot` cobre o caso de ele já ter passado
  await page.evaluate(`new Promise((done) => {
    const ready = () => document.querySelector("html-stage")?.stsRoot;
    document.addEventListener("sts-ready", done, { once: true });
    const poll = setInterval(() => ready() && (clearInterval(poll), done()), 100);
  })`);
  await sleep(2000);
  const state = await page.evaluate(`({ glCanvas: document.querySelectorAll("canvas[data-stage3d]").length,
    panel: !!document.querySelector("[data-sts-errors]") })`);
  console.log("pronto:", state);
  await page.screenshot(join(capturas, "scene3d-1.png"));
  check(state.glCanvas === 1, "sem canvas WebGL");
  check(!state.panel, "painel de erros na página");
  const errors = page.errors();
  check(!errors.length, errors.join("\n"));
  console.log("console:", page.logs);
  console.log("OK: 0 erros de console");
} catch (error) {
  console.log("console:", page.logs);
  throw error;
} finally {
  await page.close();
  server.close();
}
