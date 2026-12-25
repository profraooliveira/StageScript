/**
 * Verificação real do demo/cube3d (Stage3D/WebGL por SwiftShader): espera o FPS, arrasta o mouse,
 * grava capturas/cube3d-{1,2}.png e falha com erro no console.
 * `npm run build && node scripts/capture-cube3d.mjs`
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
const page = await browser({ width: 700, height: 480 });
const state = () =>
  page.evaluate(`(() => { const m = document.querySelector("html-stage").stsRoot;
    return { frames: m.frames, yaw: Math.round(m.rotationYaw), pitch: Math.round(m.rotationPitch), label: m.label.text,
      glCanvas: document.querySelectorAll("canvas[data-stage3d]").length }; })()`);
try {
  await page.open(`${url}/demo/cube3d/`);
  await page.until(`document.querySelector("html-stage")?.stsRoot?.label.text.startsWith("FPS:")`, 60000);
  const [x, y] = await page.evaluate(`(() => { const r = document.querySelector("html-stage").getBoundingClientRect(); return [r.x, r.y]; })()`);
  const first = await state();
  console.log("girando sozinho:", first);
  await page.screenshot(join(capturas, "cube3d-1.png"));

  await page.drag([x + 200, y + 150], [x + 420, y + 260]);
  await sleep(300);
  const dragged = await state();
  console.log("depois do arrasto:", dragged);
  await page.screenshot(join(capturas, "cube3d-2.png"));
  check(dragged.pitch < first.pitch - 30, "o arrasto não girou o cubo");
  check(dragged.frames > first.frames, "o laço de quadros parou");
  check(dragged.glCanvas === 1, "sem canvas WebGL");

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
