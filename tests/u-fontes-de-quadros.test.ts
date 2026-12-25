import { afterEach, describe, expect, it, vi } from "vitest";
import { GifSource } from "../src/display/timeline/GifSource";
import { LottieSource } from "../src/display/timeline/LottieSource";
import { VideoSource } from "../src/display/timeline/VideoSource";
import { createSurface } from "../src/display/timeline/FrameSource";

/** GIF 4×4 animado, três quadros (100 ms, 200 ms e 40 ms). */
const GIF = Uint8Array.from(atob("R0lGODlhBAAEAPEAAOY5RvHEDy7McRQUKCH/C05FVFNDQVBFMi4wAwEAAAAh+QQECgAAACwAAAAABAAEAAACCgQIECBAgAABAgUAIfkECRQAAwAsAQABAAIAAgAAAgPMmBQAIfkEBAAAAAAsAAAAAAEAAQAAAgJUAQA7"), (c) => c.charCodeAt(0));

const desenhos = () => {
  const imagens: unknown[] = [];
  const ctx = { drawImage: (...a: unknown[]) => imagens.push(a[0]) } as unknown as CanvasRenderingContext2D;
  return { ctx, imagens };
};
const superficies = () => {
  const criadas: Array<{ pixels: number }> = [];
  const createSurface = (() => {
    const s = { pixels: 0, getContext: () => ({ putImageData: () => s.pixels++ }) };
    criadas.push(s);
    return s;
  }) as any;
  return { criadas, createSurface };
};

afterEach(() => vi.unstubAllGlobals());

describe("GifSource", () => {
  it("sem ImageDecoder decodifica o GIF e cria cada quadro uma única vez, ao desenhar", async () => {
    vi.stubGlobal("ImageData", class {});
    const { criadas, createSurface } = superficies();
    const gif = new GifSource(GIF, { createSurface });
    await gif.ready;
    expect([gif.width, gif.height, gif.totalFrames, gif.framesLoaded]).toEqual([4, 4, 3, 3]);
    expect(gif.frameRate).toBeCloseTo(3 / gif.durations.reduce((a, b) => a + b, 0), 10);
    expect(criadas).toHaveLength(0);
    const { ctx, imagens } = desenhos();
    gif.draw(ctx, 2);
    gif.draw(ctx, 2);
    expect(criadas).toHaveLength(1);
    expect(imagens).toEqual([criadas[0], criadas[0]]);
  });

  it("sem superfície de desenho ou fora da faixa não desenha nada", async () => {
    const gif = new GifSource(GIF, { createSurface: () => null });
    await gif.ready;
    const { ctx, imagens } = desenhos();
    gif.draw(ctx, 1);
    gif.draw(ctx, 99);
    expect(imagens).toEqual([]);
  });

  it("resposta HTTP de erro rejeita ready citando o endereço", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    const gif = new GifSource("falta.gif");
    await expect(gif.ready).rejects.toThrow("Não foi possível carregar a imagem: falta.gif");
    expect([gif.totalFrames, gif.frameRate]).toEqual([1, 0]);
  });

  it.each([
    ["PNG", 0x89],
    ["WebP", 0x52],
  ])("%s animado exige ImageDecoder", async (_nome, primeiro) => {
    await expect(new GifSource(Uint8Array.of(primeiro, 0, 0, 0)).ready).rejects.toThrow("só GIF animado");
  });

  it("com ImageDecoder usa os quadros do navegador e os libera no dispose", async () => {
    const fechados: string[] = [];
    vi.stubGlobal("ImageDecoder", class {
      static isTypeSupported = async (tipo: string) => tipo === "image/png";
      tracks = { ready: Promise.resolve(), selectedTrack: { frameCount: 2 } };
      completed = Promise.resolve();
      decode = async ({ frameIndex }: { frameIndex: number }) => ({
        image: { displayWidth: 8, displayHeight: 6, duration: frameIndex ? 250_000 : 0, close: () => fechados.push("quadro") },
      });
      close() { fechados.push("decoder"); }
    });
    let n = 0;
    vi.stubGlobal("createImageBitmap", async () => {
      const id = `bitmap${++n}`;
      return { id, close: () => fechados.push(id) };
    });
    const png = new GifSource(Uint8Array.of(0x89, 0x50));
    await png.ready;
    expect([png.width, png.height, png.durations]).toEqual([8, 6, [0.1, 0.25]]);
    expect(fechados).toEqual(["quadro", "quadro", "decoder"]);
    const { ctx, imagens } = desenhos();
    png.draw(ctx, 2);
    expect((imagens[0] as any).id).toBe("bitmap2");
    fechados.length = 0;
    png.dispose();
    expect(fechados).toEqual(["bitmap1", "bitmap2"]);
    // os quadros liberados não voltam a ser desenhados
    imagens.length = 0;
    png.draw(ctx, 1);
    png.draw(ctx, 2);
    expect(imagens).toEqual([]);
  });
});

describe("LottieSource: entradas e falhas", () => {
  const json = { w: 10, h: 20, fr: 25, ip: 0, op: 5, layers: [], markers: [{ cm: '{"name":"salto"}', tm: 2 }, { cm: "queda\r\nextra", tm: 3 }, { cm: "", tm: 4 }] };
  const lottie = (animacao: any = { isLoaded: true, goToAndStop: vi.fn(), destroy: vi.fn() }) => {
    const pedidos: any[] = [];
    return { pedidos, animacao, loadAnimation: (p: any) => (pedidos.push(p), animacao) };
  };

  it("marcadores em JSON ou texto viram rótulos em base 1", async () => {
    const lib = lottie();
    const fonte = new LottieSource(JSON.stringify(json), { lottie: lib, createSurface: () => null });
    await fonte.ready;
    expect(fonte.labels).toEqual({ salto: 3, queda: 4 });
    expect([fonte.width, fonte.height, fonte.frameRate, fonte.totalFrames]).toEqual([10, 20, 25, 5]);
  });

  it("baixa o JSON por endereço e resolve os arquivos relativos à pasta dele", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(json)));
    const lib = lottie();
    await new LottieSource("anim/heroi.json", { lottie: lib, createSurface: () => null }).ready;
    expect(lib.pedidos[0].assetsPath).toBe("anim/");
  });

  it("não altera o objeto recebido", async () => {
    const lib = lottie();
    const original = structuredClone(json);
    await new LottieSource(original, { lottie: lib, createSurface: () => null }).ready;
    lib.pedidos[0].animationData.layers.push("mexido");
    expect(original.layers).toEqual([]);
  });

  it("rejeita ready com endereço que falha, JSON sem camadas e renderer sem contêiner", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    await expect(new LottieSource("x.json", { lottie: lottie() }).ready).rejects.toThrow("Não foi possível carregar o Lottie: x.json");
    await expect(new LottieSource({ w: 1 }, { lottie: lottie() }).ready).rejects.toThrow("inválido");
    await expect(new LottieSource({ layers: [], ip: 5, op: 5 }, { lottie: lottie() }).ready).rejects.toThrow("inválido");
    await expect(new LottieSource(json, { lottie: lottie(), renderer: "svg" }).ready).rejects.toThrow('renderer "canvas"');
  });

  it("espera o DOMLoaded e propaga data_failed", async () => {
    for (const evento of ["DOMLoaded", "data_failed"]) {
      const ouvintes: Record<string, () => void> = {};
      const lib = lottie({ isLoaded: false, addEventListener: (t: string, f: () => void) => (ouvintes[t] = f) });
      const fonte = new LottieSource(json, { lottie: lib, createSurface: () => null });
      await new Promise((r) => setTimeout(r, 0));
      ouvintes[evento]!();
      if (evento === "DOMLoaded") await expect(fonte.ready).resolves.toBeUndefined();
      else await expect(fonte.ready).rejects.toThrow("não carregou a animação");
    }
  });

  it("só reposiciona quando o quadro muda e não desenha depois do dispose", async () => {
    const lib = lottie();
    const fonte = new LottieSource(json, { lottie: lib, createSurface: () => ({ getContext: () => ({}) }) as any });
    await fonte.ready;
    const { ctx, imagens } = desenhos();
    fonte.draw(ctx, 3);
    fonte.draw(ctx, 3);
    expect(lib.animacao.goToAndStop.mock.calls).toEqual([[2, true]]);
    expect(imagens).toHaveLength(2);
    fonte.dispose();
    fonte.draw(ctx, 4);
    expect(imagens).toHaveLength(2);
    expect(lib.animacao.destroy).toHaveBeenCalledOnce();
  });
});

describe("VideoSource: falhas e reprodução", () => {
  const video = (extra: Record<string, unknown> = {}) => {
    const v: any = {
      readyState: 4, duration: 2, muted: false, loop: false, paused: true, currentTime: 0, volume: 1, playbackRate: 1,
      addEventListener() {}, removeEventListener() {},
      play() { v.paused = false; return Promise.resolve(); },
      pause() { v.paused = true; },
      ...extra,
    };
    return v;
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it("frameRate inválido é RangeError", () => {
    expect(() => new VideoSource(video(), { frameRate: 0 })).toThrow(RangeError);
  });

  it("sem documento e com erro de mídia, ready rejeita", async () => {
    await expect(new VideoSource("filme.mp4").ready).rejects.toThrow("Não há documento");
    await expect(new VideoSource(video({ error: {} })).ready).rejects.toThrow("Não foi possível carregar o vídeo");
  });

  it("autoplay recusado pelo navegador tenta de novo sem som", async () => {
    let chamadas = 0;
    const v = video();
    v.play = () => (++chamadas === 1 ? Promise.reject({ name: "NotAllowedError" }) : (v.paused = false, Promise.resolve()));
    new VideoSource(v).play();
    await tick();
    expect([chamadas, v.muted, v.paused]).toEqual([2, true, false]);
  });

  it("outros erros de reprodução não silenciam o vídeo", async () => {
    const v = video({ play: () => Promise.reject({ name: "AbortError" }) });
    new VideoSource(v).play();
    await tick();
    expect(v.muted).toBe(false);
  });

  it("volume, loop e velocidade vão ao elemento, com a velocidade dentro da faixa dos navegadores", () => {
    const v = video();
    const fonte = new VideoSource(v, { loop: false, muted: true });
    expect([v.muted, v.loop]).toEqual([true, false]);
    fonte.volume = 0.3;
    fonte.loop = true;
    fonte.playbackRate = 100;
    expect([fonte.volume, fonte.loop, fonte.playbackRate]).toEqual([0.3, true, 16]);
    fonte.playbackRate = 0;
    expect(fonte.playbackRate).toBe(16);
    v.paused = false;
    fonte.dispose();
    expect(v.paused).toBe(true);
  });
});

describe("createSurface", () => {
  it("fora do navegador devolve null; usa OffscreenCanvas ou um canvas da página", () => {
    expect(createSurface(4, 4)).toBeNull();
    vi.stubGlobal("document", { createElement: () => ({}) });
    expect(createSurface(4, 5)).toEqual({ width: 4, height: 5 });
    vi.stubGlobal("OffscreenCanvas", class { constructor(public width: number, public height: number) {} });
    expect(createSurface(6, 7)).toMatchObject({ width: 6, height: 7 });
  });
});
