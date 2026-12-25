import { beforeEach, describe, expect, it, vi } from "vitest";
import { Bitmap } from "../src/display/Bitmap";
import { BitmapData } from "../src/display/BitmapData";
import { Library } from "../src/display/Library";
import { MovieClip } from "../src/display/MovieClip";
import { Sprite } from "../src/display/Sprite";
import { Stage } from "../src/display/Stage";
import { Event } from "../src/events/Event";

function clipOf(frames: number, labels?: Record<string, number>): MovieClip {
  Library.define("t", { frames: new Array(frames).fill(null), labels });
  return Library.create("t");
}

beforeEach(() => Library.clear());

describe("MovieClip: linha do tempo", () => {
  it("começa vazio com um quadro", () => {
    const clip = new MovieClip();
    expect([clip.currentFrame, clip.totalFrames, clip.framesLoaded]).toEqual([1, 1, 1]);
    expect(clip.currentLabel).toBeNull();
    expect(clip.currentScene.name).toBe("Scene 1");
  });

  it("avança a cada stage._tick() e volta ao início", () => {
    const stage = new Stage();
    const clip = clipOf(3);
    stage.addChild(clip);
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      stage._tick();
      seen.push(clip.currentFrame);
    }
    expect(seen).toEqual([2, 3, 1, 2]);
  });

  it("stop, play, nextFrame, prevFrame", () => {
    const clip = clipOf(3);
    clip.stop();
    clip._advanceFrame();
    expect([clip.currentFrame, clip.isPlaying]).toEqual([1, false]);
    clip.play();
    clip._advanceFrame();
    expect(clip.currentFrame).toBe(2);
    clip.nextFrame();
    clip.nextFrame();
    expect([clip.currentFrame, clip.isPlaying]).toEqual([3, false]);
    clip.prevFrame();
    expect(clip.currentFrame).toBe(2);
  });

  it("gotoAnd* por número e rótulo", () => {
    const clip = clipOf(10, { run: 2, jump: 9 });
    clip.gotoAndStop("jump");
    expect([clip.currentFrame, clip.currentLabel, clip.currentFrameLabel]).toEqual([9, "jump", "jump"]);
    clip.gotoAndStop(5);
    expect([clip.currentLabel, clip.currentFrameLabel]).toEqual(["run", null]);
    clip.gotoAndPlay("3");
    expect([clip.currentFrame, clip.isPlaying]).toEqual([3, true]);
    clip.gotoAndStop(99);
    expect(clip.currentFrame).toBe(10);
    expect(() => clip.gotoAndStop("nada")).toThrow(/nada/);
    expect(clip.currentLabels.map((l) => [l.name, l.frame])).toEqual([["run", 2], ["jump", 9]]);
  });

  it("cenas: currentFrame relativo à cena", () => {
    Library.define("s", {
      frames: [null, null, null, null, null],
      scenes: [{ name: "intro", numFrames: 2 }, { name: "game", numFrames: 3 }],
    });
    const clip = Library.create("s");
    clip.gotoAndStop(2, "game");
    expect([clip.currentScene.name, clip.currentFrame, clip.totalFrames]).toEqual(["game", 2, 5]);
    clip.prevScene();
    expect(clip.currentScene.name).toBe("intro");
    expect(clip.scenes.map((s) => s.numFrames)).toEqual([2, 3]);
  });

  it("frame scripts: quadro atual adiado, demais ao entrar; stop no quadro 1 segura o clipe", () => {
    const clip = clipOf(3);
    const first = vi.fn(function (this: MovieClip) {
      this.stop();
    });
    clip.addFrameScript(0, first);
    expect(first).not.toHaveBeenCalled();
    clip._advanceFrame();
    clip._advanceFrame();
    expect(first).toHaveBeenCalledTimes(1);
    expect(clip.currentFrame).toBe(1);
  });

  it("frame scripts com goto encadeado e remoção", () => {
    const clip = clipOf(4);
    const calls: number[] = [];
    clip.addFrameScript(
      1, () => { calls.push(2); clip.gotoAndStop(4); calls.push(20); },
      3, () => calls.push(4),
    );
    clip._advanceFrame();
    expect(calls).toEqual([2, 20, 4]);
    expect(clip.currentFrame).toBe(4);
    clip.addFrameScript(3, null);
    clip.gotoAndStop(1);
    clip.gotoAndStop(4);
    expect(calls).toHaveLength(3);
  });

  it("frameRate próprio do símbolo", () => {
    const stage = new Stage(undefined, { frameRate: 60 });
    Library.define("slow", { frames: [null, null, null, null], frameRate: 30 });
    const clip = Library.create("slow");
    stage.addChild(clip);
    for (let i = 0; i < 4; i++) stage._tick();
    expect(clip.currentFrame).toBe(3);
  });

  it("continua recebendo ENTER_FRAME", () => {
    const stage = new Stage();
    const clip = clipOf(2);
    stage.addChild(clip);
    const onFrame = vi.fn();
    clip.addEventListener(Event.ENTER_FRAME, onFrame);
    stage._tick();
    expect(onFrame).toHaveBeenCalledTimes(1);
    clip.removeEventListener(Event.ENTER_FRAME, onFrame);
  });
});

describe("MovieClip: conteúdo dos quadros", () => {
  it("função de desenho, BitmapData e região", () => {
    const draw = vi.fn();
    const data = new BitmapData(20, 10);
    Library.define("m", { frames: [draw, data, { bitmapData: data, rect: data.rect }] });
    const clip = Library.create("m");
    expect(draw).toHaveBeenCalledTimes(1);
    expect(clip.numChildren).toBe(1);
    clip.gotoAndStop(2);
    expect(clip.numChildren).toBe(1);
    expect((clip.getChildAt(0) as Bitmap).bitmapData).toBe(data);
    expect([clip.width, clip.height]).toEqual([20, 10]);
  });

  it("listas de filhos mantêm instâncias nomeadas e preservam filhos do código", () => {
    Library.define("leg", { frames: [null] });
    const shared = { symbol: "leg", name: "leg", x: 5 };
    Library.define("body", { frames: [[shared], [{ ...shared, x: 9 }], []] });
    const clip = Library.create("body");
    const extra = new Sprite();
    clip.addChild(extra);
    const leg = clip.getChildByName("leg")!;
    expect(leg.x).toBe(5);
    expect((clip as unknown as { leg: unknown }).leg).toBe(leg);
    clip.gotoAndStop(2);
    expect(clip.getChildByName("leg")).toBe(leg);
    expect(leg.x).toBe(9);
    clip.gotoAndStop(3);
    expect(clip.numChildren).toBe(1);
    expect(clip.getChildAt(0)).toBe(extra);
    clip.gotoAndStop(1);
    expect(clip.getChildAt(0)).toBe(leg);
  });
});

describe("filhos criados pela linha do tempo", () => {
  it("mostram o quadro 1 no ciclo em que surgem", () => {
    const stage = new Stage();
    Library.define("kid", { frames: [null, null, null] });
    Library.define("parent", { frames: [[], [{ symbol: "kid", name: "kid" }]] });
    const parent = Library.create("parent");
    stage.addChild(parent);
    stage._tick();
    const kid = parent.getChildByName("kid") as MovieClip;
    expect(kid.currentFrame).toBe(1);
    parent.stop();
    stage._tick();
    expect(kid.currentFrame).toBe(2);
  });
});

describe("Library", () => {
  it("define/link/attach/create", () => {
    Library.define("Hero", { frames: [null, null], labels: { run: 2 } });
    class Hero extends MovieClip {
      constructor() {
        super();
        Library.attach(this, "Hero");
      }
    }
    Library.link("Hero", Hero);
    const hero = Library.create<Hero>("Hero");
    expect(hero).toBeInstanceOf(Hero);
    expect(hero.totalFrames).toBe(2);
    expect(new Hero().totalFrames).toBe(2);
  });

  it("aplica o símbolo a classes vinculadas sem attach, Sprite e Bitmap", () => {
    const data = new BitmapData(4, 4);
    Library.define("img", { frames: [data] });
    class Box extends Sprite {}
    Library.link("img", Box);
    expect(Library.create<Box>("img").numChildren).toBe(1);
    const bitmap = new Bitmap();
    Library.attach(bitmap, "img");
    expect(bitmap.bitmapData).toBe(data);
    expect(() => Library.create("x")).toThrow(ReferenceError);
  });

  it("spritesheet", () => {
    const sheet = Library.sliceSheet(new BitmapData(64, 32), { frameWidth: 32, frameHeight: 16, count: 3 });
    expect(sheet.frames.map((f) => [f.rect.x, f.rect.y])).toEqual([[0, 0], [32, 0], [0, 16]]);
    Library.defineFromSheet("walk", sheet, { labels: { a: 2 } });
    const clip = Library.create("walk");
    expect(clip.totalFrames).toBe(3);
    clip.gotoAndStop("a");
    expect([clip.width, clip.height]).toEqual([32, 16]);
  });
});
