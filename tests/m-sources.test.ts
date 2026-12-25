import { beforeEach, describe, expect, it, vi } from "vitest";
import { Library } from "../src/display/Library";
import { MovieClip } from "../src/display/MovieClip";
import { Stage } from "../src/display/Stage";
import { decodeGif } from "../src/display/timeline/gifDecoder";
import { LottieSource } from "../src/display/timeline/LottieSource";
import { VideoSource } from "../src/display/timeline/VideoSource";
import { Event } from "../src/events/Event";
import { IOErrorEvent } from "../src/events/IOErrorEvent";

/** GIF 4×4: vermelho; 2×2 amarelo com um pixel transparente (disposal 2); 1 pixel verde. */
const GIF = Uint8Array.from(atob("R0lGODlhBAAEAPEAAOY5RvHEDy7McRQUKCH/C05FVFNDQVBFMi4wAwEAAAAh+QQECgAAACwAAAAABAAEAAACCgQIECBAgAABAgUAIfkECRQAAwAsAQABAAIAAgAAAgPMmBQAIfkEBAAAAAAsAAAAAAEAAQAAAgJUAQA7"), (c) => c.charCodeAt(0));

class FakeVideo {
  readyState = 4;
  duration = 2;
  videoWidth = 64;
  videoHeight = 48;
  error = null;
  muted = false;
  loop = false;
  volume = 1;
  playbackRate = 1;
  paused = true;
  ended = false;
  seeks: number[] = [];
  private _time = 0;
  get currentTime() { return this._time; }
  set currentTime(value: number) { this.seeks.push(value); this._time = value; }
  /** reprodução "do navegador" */
  run(seconds: number) { this._time = (this._time + seconds) % this.duration; }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  addEventListener() {}
  removeEventListener() {}
}

const video = (fake: FakeVideo, options = {}) => new VideoSource(fake as unknown as HTMLVideoElement, options);
const ready = (clip: MovieClip) => new Promise((resolve) => clip.addEventListener(Event.COMPLETE, resolve));
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => Library.clear());

describe("tempo em quadros próprios", () => {
  const clip = () => {
    Library.define("t", { frames: new Array(10).fill(null), frameRate: 10, labels: { meio: { time: 0.5 }, fim: 10 } });
    return Library.create("t");
  };

  it("currentTime, duration, gotoTime e rótulos por tempo", () => {
    const c = clip();
    expect([c.duration, c.currentTime, c.frameRate]).toEqual([1, 0, 10]);
    c.gotoTimeAndStop(0.35);
    expect([c.currentFrame, c.isPlaying]).toEqual([4, false]);
    expect(c.currentTime).toBeCloseTo(0.35);
    c.gotoAndStop("meio");
    expect([c.currentFrame, c.currentTime]).toEqual([6, 0.5]);
    c.addLabel("quase", { time: 0.81 });
    c.gotoAndStop("quase");
    expect(c.currentFrame).toBe(9);
    c.currentTime = 99;
    expect([c.currentFrame, c.currentLabel]).toEqual([10, "fim"]);
  });

  it("playbackRate e loop=false no palco", () => {
    const stage = new Stage(undefined, { frameRate: 20 });
    const c = clip();
    stage.addChild(c);
    c.loop = false;
    c.playbackRate = 4; // 40 quadros/s num palco de 20: 2 por tick
    stage._tick();
    expect(c.currentFrame).toBe(3);
    for (let i = 0; i < 10; i++) stage._tick();
    expect([c.currentFrame, c.isPlaying]).toEqual([10, false]);
    c.play();
    expect([c.currentFrame, c.isPlaying]).toEqual([1, true]);
  });

  it("frameRate muda a duração", () => {
    const c = clip();
    c.frameRate = 20;
    expect(c.duration).toBe(0.5);
    expect(() => (c.frameRate = 0)).toThrow(RangeError);
  });
});

describe("decodificador de GIF", () => {
  const pixel = (data: Uint8ClampedArray, x: number, y: number) => Array.from(data.subarray((y * 4 + x) * 4, (y * 4 + x) * 4 + 4));
  const RED = [230, 57, 70, 255];
  const YELLOW = [241, 196, 15, 255];

  it("tamanho, durações, transparência e disposal", () => {
    const gif = decodeGif(GIF);
    expect([gif.width, gif.height]).toEqual([4, 4]);
    expect(gif.frames.map((f) => f.duration)).toEqual([0.1, 0.2, 0.1]);
    const [a, b, c] = gif.frames.map((f) => f.data);
    expect(pixel(a!, 2, 1)).toEqual(RED);
    expect([pixel(b!, 1, 1), pixel(b!, 2, 1), pixel(b!, 2, 2)]).toEqual([YELLOW, RED, YELLOW]);
    expect([pixel(c!, 0, 0), pixel(c!, 1, 1), pixel(c!, 3, 3)]).toEqual([[46, 204, 113, 255], [0, 0, 0, 0], RED]);
  });

  it("LZW com dicionário crescendo (GIF do demo)", async () => {
    const { readFileSync } = await import("node:fs");
    const gif = decodeGif(readFileSync(new URL("../demo/movieclip/anim.gif", import.meta.url)));
    expect(gif.frames.length).toBe(6);
  });

  it("fromGif: quadros com durações próprias", async () => {
    const stage = new Stage(undefined, { frameRate: 10 });
    const clip = MovieClip.fromGif(GIF);
    stage.addChild(clip);
    expect([clip.totalFrames, clip.duration]).toEqual([1, 0]);
    await ready(clip);
    expect([clip.totalFrames, clip.framesLoaded, clip.width, clip.height]).toEqual([3, 3, 4, 4]);
    expect(clip.duration).toBeCloseTo(0.4);
    const seen = [1, 2, 3, 4].map(() => (stage._tick(), clip.currentFrame));
    expect(seen).toEqual([2, 2, 3, 1]);
    clip.gotoTimeAndStop(0.25);
    expect(clip.currentFrame).toBe(2);
  });

  it("goto e script antes de carregar valem depois; falha vira IO_ERROR", async () => {
    const clip = MovieClip.fromGif(GIF);
    const script = vi.fn();
    clip.addFrameScript(2, script);
    clip.gotoAndStop(3);
    await ready(clip);
    expect([clip.currentFrame, clip.isPlaying, script.mock.calls.length]).toEqual([3, false, 1]);

    const bad = MovieClip.fromGif(new Uint8Array([0x47, 1, 2, 3]));
    const error = await new Promise<IOErrorEvent>((r) => bad.addEventListener(IOErrorEvent.IO_ERROR, r));
    expect(error.text).toMatch(/GIF/);
    expect(bad.totalFrames).toBe(1);
  });
});

describe("vídeo (fake)", () => {
  it("quadro ↔ tempo, seek, scripts e reprodução nativa", async () => {
    const fake = new FakeVideo();
    const clip = new MovieClip(video(fake, { frameRate: 10 }));
    await ready(clip);
    expect([clip.totalFrames, clip.duration, clip.width]).toEqual([20, 2, 64]);
    clip.gotoAndStop(11);
    expect(fake.seeks.at(-1)).toBeCloseTo(1, 2);
    expect([clip.currentFrame, fake.paused]).toEqual([11, true]);
    expect(clip.currentTime).toBeCloseTo(1, 2);

    const ran: number[] = [];
    clip.addFrameScript(11, () => ran.push(12), 12, () => ran.push(13));
    clip.play();
    clip._advanceFrame(); // script pendente
    clip._advanceFrame();
    expect(fake.paused).toBe(false);
    fake.run(0.35);
    clip._advanceFrame();
    expect([clip.currentFrame, ran]).toEqual([14, [12, 13]]);

    clip.playbackRate = 2;
    clip.soundTransform = { volume: 0.25, pan: 0 };
    expect([fake.playbackRate, fake.volume]).toEqual([2, 0.25]);
    clip.stop();
    expect(fake.paused).toBe(true);
    clip.gotoTimeAndStop(0.55);
    expect([clip.currentFrame, fake.currentTime]).toEqual([6, 0.55]);
  });

  it("script com stop() para o vídeo no quadro; laço volta ao início", async () => {
    const fake = new FakeVideo();
    const clip = new MovieClip(video(fake, { frameRate: 10 }));
    await ready(clip);
    clip.addFrameScript(3, () => clip.stop());
    clip._advanceFrame();
    fake.run(0.9);
    clip._advanceFrame();
    expect([clip.currentFrame, clip.isPlaying, fake.paused]).toEqual([4, false, true]);
    clip.addFrameScript(3, null);
    clip.gotoAndPlay(20);
    clip._advanceFrame();
    fake.run(0.2);
    clip._advanceFrame();
    expect([clip.currentFrame, fake.loop]).toEqual([2, true]);
  });

  it("Library.define com video exige MovieClip e desenha no contexto", async () => {
    Library.define("v", { video: "x.webm", labels: { a: { time: 1 } } });
    const clip = Library.create("v"); // sem documento: falha de carga
    await new Promise((r) => clip.addEventListener(IOErrorEvent.IO_ERROR, r));
    expect(() => Library.attach({}, "v")).toThrow(TypeError);

    const fake = new FakeVideo();
    Library.define("s", { source: () => video(fake), labels: { a: { time: 1 } } });
    const ok = Library.create("s");
    await ready(ok);
    ok.gotoAndStop("a");
    expect(ok.currentFrame).toBe(31);
    const drawImage = vi.fn();
    ok._renderSelf({ drawImage } as unknown as CanvasRenderingContext2D);
    expect(drawImage).toHaveBeenCalledWith(fake, 0, 0, 64, 48);
  });
});

describe("Lottie (fake)", () => {
  const json = { fr: 20, ip: 0, op: 40, w: 100, h: 50, layers: [], markers: [{ tm: 0, cm: "inicio" }, { tm: 20, cm: '{"name":"meio"}' }] };
  const library = () => {
    const goToAndStop = vi.fn();
    return { goToAndStop, loadAnimation: vi.fn(() => ({ isLoaded: true, goToAndStop, destroy() {} })) };
  };

  it("marcadores viram rótulos e o quadro é exato", async () => {
    const fake = library();
    const context = {};
    const surface = { getContext: () => context } as unknown as HTMLCanvasElement;
    const clip = MovieClip.fromLottie(json, { lottie: fake, createSurface: () => surface });
    await ready(clip);
    expect([clip.totalFrames, clip.frameRate, clip.duration]).toEqual([40, 20, 2]);
    clip.gotoAndStop("meio");
    expect([clip.currentFrame, clip.currentTime]).toEqual([21, 1]);
    const drawImage = vi.fn();
    clip._renderSelf({ drawImage } as unknown as CanvasRenderingContext2D);
    expect(fake.goToAndStop).toHaveBeenCalledWith(20, true);
    expect(drawImage).toHaveBeenCalledWith(surface, 0, 0, 100, 50);
    expect(fake.loadAnimation.mock.calls[0]).toMatchObject([{ renderer: "canvas", autoplay: false, rendererSettings: { context } }]);
  });

  it("palco só aceita renderer canvas", async () => {
    const source = new LottieSource(json, { renderer: "svg", lottie: library() });
    await expect(source.ready).rejects.toThrow(/canvas/);
    await tick();
  });
});
