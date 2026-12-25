// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { Html } from "../src/html/Html";
import { HtmlMovieClip } from "../src/html/HtmlMovieClip";
import { registerClass } from "../src/utils/registerClass";

const make = (html: string): HTMLElement => {
  const holder = document.createElement("div"); // solto: sem laço de quadros
  holder.innerHTML = html;
  return holder.firstElementChild as HTMLElement;
};
const visible = (element: Element) =>
  Array.from(element.querySelectorAll("sts-frame")).map((f) => ((f as HTMLElement).style.display === "none" ? 0 : 1)).join("");

const FRAMES = `<sts-movieclip frame-rate="10">
  <sts-frame label="parado">a</sts-frame><sts-frame label="correr" duration="3">b</sts-frame><sts-frame>c</sts-frame>
</sts-movieclip>`;

describe("HtmlMovieClip com sts-frame", () => {
  it("é o padrão da tag e mostra só o quadro atual", () => {
    const element = make(FRAMES);
    const clip = Html.wrap<HtmlMovieClip>(element);
    expect(clip).toBeInstanceOf(HtmlMovieClip);
    expect([clip.totalFrames, clip.duration, visible(element)]).toEqual([5, 0.5, "100"]);
    clip.gotoAndStop("correr");
    expect([clip.currentFrame, visible(element)]).toEqual([2, "010"]);
    clip.nextFrame();
    clip.nextFrame();
    expect([clip.currentFrame, clip.currentLabel, visible(element)]).toEqual([4, "correr", "010"]);
    clip.gotoTimeAndStop(0.45);
    expect([clip.currentFrame, visible(element)]).toEqual([5, "001"]);
  });

  it("roda, com laço, script e atributos loop/autoplay", () => {
    const clip = Html.wrap<HtmlMovieClip>(make(FRAMES));
    clip.frameRate = 60; // taxa da página: um quadro por passo
    const script = vi.fn(function (this: unknown) { expect(this).toBe(clip); });
    clip.addFrameScript(4, script);
    const seen = [1, 2, 3, 4, 5].map(() => (clip._advanceFrame(), clip.currentFrame));
    expect(seen).toEqual([2, 3, 4, 5, 1]);
    expect(script).toHaveBeenCalledTimes(1);

    const still = Html.wrap<HtmlMovieClip>(make('<sts-movieclip autoplay="false" loop="false"><sts-frame duration="2"></sts-frame></sts-movieclip>'));
    expect([still.isPlaying, still.loop]).toEqual([false, false]);
  });

  it("herança, sts-class e attachAll", () => {
    class Hero extends HtmlMovieClip {
      constructor() {
        super();
        this.addLabel("pulo", { frame: 2 });
        this.gotoAndStop("pulo");
      }
    }
    registerClass("m.Hero", Hero);
    const root = make('<div><sts-movieclip sts-class="m.Hero"><sts-frame></sts-frame><sts-frame></sts-frame></sts-movieclip><sts-movieclip></sts-movieclip></div>');
    const [hero, plain] = Html.attachAll(root) as HtmlMovieClip[];
    expect([hero!.constructor, hero!.currentFrame, plain!.constructor]).toEqual([Hero, 2, HtmlMovieClip]);
  });
});

describe("HtmlMovieClip com animações do elemento", () => {
  it("totalFrames pela maior duração; goto posiciona e pausa", () => {
    const element = make('<sts-movieclip frame-rate="10"><i></i></sts-movieclip>') as any;
    const animation = (endTime: number, duration = endTime) => ({
      currentTime: 0, pause: vi.fn(), effect: { getComputedTiming: () => ({ endTime, duration, delay: 0 }) },
    });
    const short = animation(500);
    const endless = animation(Infinity, 2000);
    element.getAnimations = vi.fn(() => [short, endless]);
    const clip = Html.wrap<HtmlMovieClip>(element);
    expect(element.getAnimations).toHaveBeenCalledWith({ subtree: true });
    expect([clip.totalFrames, clip.duration]).toEqual([20, 2]);
    expect(short.pause).toHaveBeenCalled();
    clip.gotoAndStop(11);
    expect([short.currentTime, endless.currentTime]).toEqual([1000, 1000]);
    clip.play();
    clip._advanceFrame();
    expect(endless.currentTime).toBeCloseTo(1000 + 1000 / 60);
    clip.frameRate = 20;
    expect(clip.totalFrames).toBe(40);
  });
});

describe("HtmlMovieClip com mídia", () => {
  it("src .gif carrega num canvas interno sem desenhar antes dele existir", async () => {
    const gif = "R0lGODlhAQABAPAAAP8AAAAAACH5BAAKAAAALAAAAAABAAEAAAICRAEAOw==";
    vi.stubGlobal("fetch", async () => new Response(Uint8Array.from(atob(gif), (c) => c.charCodeAt(0))));
    try {
      const element = make('<sts-movieclip src="a.gif"></sts-movieclip>');
      const clip = Html.wrap<HtmlMovieClip>(element);
      const errors: unknown[] = [];
      clip.addEventListener("ioError", (e) => errors.push(e));
      await new Promise((resolve) => clip.addEventListener("complete", resolve));
      expect([clip.totalFrames, element.querySelector("canvas")?.width, errors]).toEqual([1, 1, []]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("HtmlMovieClip: tipo de mídia, falhas e troca de fonte", () => {
  it("o que não é imagem nem Lottie vira um <video> dentro do elemento, e trocar src o substitui", () => {
    const element = make('<sts-movieclip src="filme.mp4?v=2" loop="false" muted></sts-movieclip>');
    const clip = Html.wrap<HtmlMovieClip>(element);
    const video = element.querySelector("video")!;
    expect([video.getAttribute("src") ?? video.src, video.loop, video.muted, clip.loop]).toEqual([expect.stringContaining("filme.mp4"), false, true, false]);
    clip.src = "outro.webm";
    expect(element.querySelectorAll("video")).toHaveLength(1);
    expect(clip.src).toBe("outro.webm");
  });

  it("mídia que não carrega dispara ioError no elemento", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    try {
      const clip = Html.wrap<HtmlMovieClip>(make('<sts-movieclip src="falta.gif"></sts-movieclip>'));
      const erro: any = await new Promise((resolve) => clip.addEventListener("ioError", resolve));
      expect(erro.text).toContain("falta.gif");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("controles de reprodução sobre sts-frame", () => {
    const clip = Html.wrap<HtmlMovieClip>(make(FRAMES));
    clip.stop();
    clip.nextFrame();
    clip.nextFrame();
    clip.prevFrame();
    expect([clip.currentFrame, clip.currentLabel, clip.currentFrameLabel, clip.framesLoaded]).toEqual([2, "correr", "correr", 5]);
    clip.gotoTimeAndStop(0.45);
    expect([clip.currentFrame, clip.currentTime.toFixed(2)]).toEqual([5, "0.45"]);
    clip.addLabel("fim", { frame: 5 });
    expect(clip.currentLabels.map((l) => l.name)).toContain("fim");
    clip.playbackRate = 2;
    clip.loop = false;
    clip.gotoTimeAndPlay(0);
    expect([clip.playbackRate, clip.loop, clip.isPlaying, clip.currentFrame]).toEqual([2, false, true, 1]);
  });
});
