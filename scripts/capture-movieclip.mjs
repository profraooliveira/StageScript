/**
 * Verifica demo/movieclip no Chrome headless (com o Vite): gera anim.webm se faltar, confere os clipes,
 * grava capturas/movieclip-{1,2}.png e falha com erro de console ou estado inesperado.
 * `node scripts/capture-movieclip.mjs`
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "./capture-hello.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const capturas = join(root, "capturas");
const port = 5197;
const url = `http://localhost:${port}/demo/movieclip/index.html`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, message) => {
  if (!ok) throw new Error(`falhou: ${message}`);
};

const vite = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--port", String(port), "--strictPort"], {
  cwd: root,
  stdio: ["ignore", "pipe", "inherit"],
});
let page;
try {
  await new Promise((resolve, reject) => {
    let text = "";
    const timer = setTimeout(() => reject(new Error(`o vite não respondeu: ${text}`)), 20000);
    vite.stdout.on("data", (d) => {
      if (!/ready in/.test((text += d))) return;
      clearTimeout(timer);
      resolve();
    });
  });
  page = await browser({ width: 760, height: 480 });
  const { evaluate } = page;
  // 60 quadros JPEG desenhados no navegador -> VP8 a 30 fps com um ffmpeg (FFMPEG=caminho ou o do Playwright).
  // Não usar MediaRecorder: o webm sai sem índice e com quadros irregulares.
  const webm = join(root, "demo/movieclip/anim.webm");
  if (!existsSync(webm)) {
    const ffmpeg = process.env.FFMPEG ?? join(homedir(), "Library/Caches/ms-playwright/ffmpeg-1011/ffmpeg-mac");
    if (!existsSync(ffmpeg)) throw new Error("defina FFMPEG=/caminho/do/ffmpeg para gerar anim.webm");
    const frames = await evaluate(`(() => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 160, height: 120 });
      const g = canvas.getContext("2d");
      return Array.from({ length: 60 }, (_, i) => {
        const n = i + 1;
        g.fillStyle = "hsl(" + n * 6 + " 70% 35%)"; g.fillRect(0, 0, 160, 120);
        g.fillStyle = "#fff"; g.font = "bold 48px sans-serif"; g.textAlign = "center"; g.fillText(n, 80, 70);
        g.fillRect(n * 2.5, 100, 8, 12);
        return canvas.toDataURL("image/jpeg", 0.95).split(",")[1];
      });
    })()`);
    const encoder = spawn(ffmpeg, ["-y", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", "30", "-i", "pipe:0",
      "-c:v", "libvpx", "-b:v", "400k", "-g", "10", webm], { stdio: ["pipe", "ignore", "inherit"] });
    for (const frame of frames) encoder.stdin.write(Buffer.from(frame, "base64"));
    encoder.stdin.end();
    const code = await new Promise((r) => encoder.once("exit", r));
    if (code !== 0) throw new Error(`ffmpeg saiu com ${code}`);
  }

  await page.open(url);
  await page.until(`!!window.demo && ["gif", "video", "lottie"].every((id) => demo.loaded.includes(id))`);
  await sleep(500);

  const state = () => evaluate(`({ failed: demo.failed.slice(), clips: Object.fromEntries(Object.entries(demo.clips)
    .map(([k, c]) => [k, { frame: c.currentFrame, total: c.totalFrames, playing: c.isPlaying }])) })`);
  const main = ["gif", "video", "lottie", "html"];
  const first = await state();
  console.log("tocando 1:", JSON.stringify(first));
  await page.screenshot(join(capturas, "movieclip-1.png"));
  await sleep(700);
  const second = await state();
  console.log("tocando 2:", JSON.stringify(second));
  await page.screenshot(join(capturas, "movieclip-2.png"));
  check(!second.failed.length, `clipes com erro: ${second.failed}`);
  for (const id of main) {
    check(second.clips[id].total > 1 && second.clips[id].playing, `${id} não está tocando`);
  }
  check(main.some((id) => first.clips[id].frame !== second.clips[id].frame), "os quadros não avançam");

  const click = (selector) => evaluate(`document.querySelector("${selector}").click()`);
  await click("#goto");
  await sleep(600);
  const third = await state();
  console.log("gotoAndStop(3):", JSON.stringify(third));
  for (const id of main) check(third.clips[id].frame === 3 && !third.clips[id].playing, `${id} não parou no quadro 3`);
  // pixels de cada canvas: o que está NA TELA, não só o contador
  const screen = () => evaluate(`["gif","video","lottie"].map((id) => {
    const c = document.getElementById(id); const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] + d[i+1] * 3 + d[i+2] * 7) | 0; return h;
  })`);
  const at3 = await screen();
  await evaluate(`["gif","video","lottie"].forEach((k) => demo.clips[k].gotoAndStop(6))`);
  await sleep(600);
  const at6 = await screen();
  console.log("telas nos quadros 3 e 6:", at3, at6);
  check(at3.every((h, i) => h !== at6[i]), "a tela não mudou do quadro 3 para o 6");

  await evaluate(`demo.clips.video.gotoAndStop(40)`);
  await sleep(600);
  await click("#play");
  const playing = [];
  for (let i = 0; i < 5; i++) {
    await sleep(200);
    playing.push(await evaluate(`demo.clips.video.currentFrame + "=" + document.getElementById("video").getContext("2d").getImageData(5, 5, 1, 1).data.slice(0, 3).join(".")`));
  }
  console.log("vídeo tocando (quadro=cor na tela):", playing.join("  "));
  check(new Set(playing.map((p) => p.split("=")[1])).size > 1, "o vídeo não muda na tela");

  await click("#stop");
  const before = await state();
  await sleep(500);
  const after = await state();
  const frames = (s) => main.map((id) => s.clips[id].frame).join();
  console.log("stop congela:", frames(before), frames(after));
  check(frames(before) === frames(after), "stop() não congelou os clipes");

  console.log("console:", page.logs);
  check(!page.errors().length, page.errors().join("\n"));
  console.log("OK: 0 erros de console");
} catch (error) {
  console.log("console:", page?.logs);
  throw error;
} finally {
  await page?.close();
  vite.kill();
  await new Promise((r) => (vite.exitCode !== null || vite.signalCode ? r() : vite.once("exit", r)));
}
