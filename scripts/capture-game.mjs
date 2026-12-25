/**
 * Verificação real do demo/game no Chrome headless: joga com mouse e teclado (pontua, pausa, perde
 * todas as vidas, reinicia), grava capturas/game-{1,2,3}.png e falha com erro no console.
 * `npm run build && node scripts/capture-game.mjs`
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
const page = await browser({ width: 700, height: 500 });
const state = () =>
  page.evaluate(`(() => { const m = document.querySelector("html-stage").stsRoot, text = (id) => document.getElementById(id).textContent;
    return { state: m.state, score: m.score, lives: m.lives, record: m.record, shipX: Math.round(m.ship.x), frame: m.ship.currentFrame,
      hud: [text("lblScore"), text("lblLives"), text("lblRecord")].join("/") }; })()`);
const rect = (selector) =>
  page.evaluate(`(() => { const r = document.querySelector("${selector}").getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);

/** Leva o mouse até a entidade mais baixa da classe pedida (ou foge dela). */
const steer = async (stage, kind) => {
  const x = await page.evaluate(`(() => { const m = document.querySelector("html-stage").stsRoot;
    const list = Array.from(m.entities).filter((e) => e.constructor.name === "${kind}" && e.y < 370).sort((a, b) => b.y - a.y);
    return list.length ? list[0].x : null; })()`);
  if (x !== null) await page.move(stage[0] + x, stage[1] + 360);
  await sleep(30);
};
const play = async (stage, kind, until, ms) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (until(await state())) return;
    await steer(stage, kind);
  }
  const dump = await page.evaluate(`(() => { const m = document.querySelector("html-stage").stsRoot; return Array.from(m.entities).map((e) => [e.constructor.name, Math.round(e.x), Math.round(e.y), e.frames]); })()`);
  throw new Error(`tempo esgotado jogando (${kind}): ${JSON.stringify(await state())} ${JSON.stringify(dump)} ${JSON.stringify(page.errors())}`);
};

try {
  await page.open(`${url}/demo/game/`);
  await page.until(`!!document.querySelector("html-stage")?.stsRoot && !!document.getElementById("btnStart")`);
  await page.evaluate(`localStorage.clear()`);
  await sleep(400);
  const stage = await rect("html-stage");
  console.log("título:", await state());

  await page.click(stage[0] + 320, stage[1] + 200);
  await page.until(`document.querySelector("html-stage").stsRoot.state === "playing"`);
  await play(stage, "Crystal", (s) => s.score >= 30, 60000);
  console.log("pontuando:", await state());
  await page.screenshot(join(capturas, "game-1.png"));

  // teclado: move a nave sem o mouse
  const before = (await state()).shipX;
  const [key, code] = before > 320 ? ["ArrowLeft", 37] : ["ArrowRight", 39];
  await page.key(key, key, code, 900);
  await sleep(200);
  const moved = (await state()).shipX;
  check(Math.abs(moved - before) > 40, `teclado não moveu a nave (${before} → ${moved})`);

  await page.key("p", "KeyP", 80);
  const paused = await state();
  check(paused.state === "paused", "P não pausou");
  await sleep(400);
  check((await state()).score === paused.score, "pontuou em pausa");
  const pause = await rect("#btnPause");
  await page.click(pause[0] + pause[2] / 2, pause[1] + pause[3] / 2);
  check((await state()).state === "playing", "botão Pausar não retomou");

  await play(stage, "Debris", (s) => s.lives < 3, 60000);
  console.log("atingido:", await state());
  await page.screenshot(join(capturas, "game-2.png"));
  await play(stage, "Debris", (s) => s.state === "over", 90000);
  await sleep(600);
  const over = await state();
  console.log("game over:", over);
  check(over.lives === 0 && over.record === over.score && over.score >= 30, "placar final");
  check(over.hud === `${over.score}/0/${over.record}`, `HUD desatualizado: ${over.hud}`);
  await page.screenshot(join(capturas, "game-3.png"));

  const start = await rect("#btnStart");
  await page.click(start[0] + start[2] / 2, start[1] + start[3] / 2);
  const again = await state();
  console.log("reinício:", again);
  check(again.state === "playing" && again.score === 0 && again.lives === 3 && again.record === over.record, "reinício");

  await page.open(`${url}/demo/game/`);
  await page.until(`!!document.querySelector("html-stage")?.stsRoot`);
  check((await state()).record === over.record, "recorde não persistiu no SharedObject");

  const errors = page.errors();
  check(!errors.length, errors.join("\n"));
  console.log("OK: 0 erros de console");
} catch (error) {
  console.log("console:", page.logs);
  throw error;
} finally {
  await page.close();
  server.close();
}
