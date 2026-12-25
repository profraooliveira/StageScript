import { afterEach, describe, expect, it, vi } from "vitest";
import { Shape } from "../src/display/Shape";
import { Sprite } from "../src/display/Sprite";
import { Stage } from "../src/display/Stage";
import { StageScaleMode } from "../src/display/StageScaleMode";
import { Event } from "../src/events/Event";
import { Matrix } from "../src/geom/Matrix";
import { Rectangle } from "../src/geom/Rectangle";
import { fakeCanvas, fakeContext } from "./b-fakes";

afterEach(() => vi.useRealTimers());

describe("quadro", () => {
  it("_tick: _advanceFrame na árvore, ENTER_FRAME (inclusive fora do palco), EXIT_FRAME, RENDER, desenho", () => {
    const log: string[] = [];
    class Probe extends Sprite {
      override _advanceFrame() {
        log.push("advance");
      }
      override _renderSelf() {
        log.push("render");
      }
    }
    const { canvas } = fakeCanvas(100, 100);
    const stage = new Stage(canvas);
    const probe = stage.addChild(new Probe());
    const orphan = new Sprite();
    const onEnter = () => log.push("orphan");
    orphan.addEventListener(Event.ENTER_FRAME, onEnter);
    probe.addEventListener(Event.ENTER_FRAME, () => log.push("enter"));
    probe.addEventListener(Event.EXIT_FRAME, () => log.push("exit"));
    probe.addEventListener(Event.RENDER, () => log.push("RENDER"));
    stage._tick();
    expect(log).toEqual(["advance", "orphan", "enter", "exit", "render"]);
    orphan.removeEventListener(Event.ENTER_FRAME, onEnter);
    log.length = 0;
    stage.invalidate();
    stage._tick();
    expect(log).toEqual(["advance", "enter", "exit", "RENDER", "render"]);
  });

  it("exceção num listener de ENTER_FRAME não interrompe os outros nem o laço", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const stage = new Stage(undefined, { frameRate: 10 });
    let frames = 0;
    stage.addEventListener(Event.ENTER_FRAME, () => {
      throw new Error("boom");
    });
    stage.addEventListener(Event.ENTER_FRAME, () => frames++);
    stage._start();
    vi.advanceTimersByTime(1000);
    stage._stop();
    expect([frames, error.mock.calls.length]).toEqual([10, 10]);
    error.mockRestore();
  });

  it("_start/_stop respeitam frameRate", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const stage = new Stage(undefined, { frameRate: 10 });
    let frames = 0;
    stage.addEventListener(Event.ENTER_FRAME, () => frames++);
    stage._start();
    vi.advanceTimersByTime(1000);
    stage._stop();
    vi.advanceTimersByTime(1000);
    expect(frames).toBe(10);
  });
});

describe("render", () => {
  it("aplica matriz, alpha acumulado, blendMode, scrollRect e máscara", () => {
    const stage = new Stage(undefined, { width: 300, height: 200, backgroundColor: 0x112233 });
    const parent = stage.addChild(new Sprite());
    parent.alpha = 0.5;
    parent.x = 7;
    const child = parent.addChild(new Shape());
    child.alpha = 0.5;
    child.blendMode = "add";
    child.scrollRect = new Rectangle(1, 2, 3, 4);
    child.graphics.beginFill(0xff0000);
    child.graphics.lineStyle(2, 0x00ff00);
    child.graphics.drawRect(0, 0, 10, 10);
    child.mask = parent.addChild(new Shape());
    (child.mask as Shape).graphics.beginFill(0);
    (child.mask as Shape).graphics.drawCircle(0, 0, 5);
    const fake = fakeContext();
    stage._render(fake.ctx);
    expect(fake.of("fillRect")).toEqual([[0, 0, 300, 200]]);
    expect(fake.of("set:fillStyle")).toEqual([["rgba(17,34,51,1)"], ["rgba(255,0,0,1)"]]);
    expect(fake.of("set:globalAlpha").at(-1)).toEqual([0.25]);
    expect(fake.of("set:globalCompositeOperation")).toEqual([["lighter"]]);
    expect(fake.of("transform")).toContainEqual([1, 0, 0, 1, 7, 0]);
    expect(fake.of("clip")).toHaveLength(2);
    expect(fake.of("rect")).toContainEqual([0, 0, 3, 4]);
    expect(fake.of("translate")).toContainEqual([-1, -2]);
    expect(fake.names().filter((n) => n === "fill")).toHaveLength(1); // a máscara não é desenhada
    expect(fake.names().filter((n) => n === "stroke")).toHaveLength(1);
    expect(fake.of("save").length).toBe(fake.of("restore").length);
  });

  it("invisível não desenha; fundo transparente usa clearRect", () => {
    const stage = new Stage();
    const s = stage.addChild(new Shape());
    s.graphics.beginFill(1);
    s.graphics.drawRect(0, 0, 1, 1);
    s.visible = false;
    stage._transparentBackground = true;
    const fake = fakeContext();
    stage._render(fake.ctx);
    expect(fake.of("clearRect")).toHaveLength(1);
    expect(fake.of("fill")).toHaveLength(0);
  });

  it("gradiente linear usa a caixa de gradiente do Flash", () => {
    const s = new Shape();
    const m = new Matrix();
    m.createGradientBox(100, 50);
    s.graphics.beginGradientFill("linear", [0, 0xffffff], [1, 1], [0, 255], m);
    s.graphics.drawRoundRect(0, 0, 100, 50, 10);
    const fake = fakeContext();
    s._renderTree(fake.ctx);
    expect(fake.of("createLinearGradient")).toEqual([[-819.2, 0, 819.2, 0]]);
    expect(fake.of("addColorStop")).toEqual([
      [0, "rgba(0,0,0,1)"],
      [1, "rgba(255,255,255,1)"],
    ]);
  });

  it("scaleMode/align posicionam o palco; NO_SCALE despacha RESIZE", () => {
    const { canvas, context } = fakeCanvas(200, 100);
    const stage = new Stage(canvas, { width: 100, height: 100 });
    canvas.width = 200;
    stage._render();
    expect(context.of("setTransform").at(-1)).toEqual([1, 0, 0, 1, 50, 0]);
    let resized = 0;
    stage.addEventListener(Event.RESIZE, () => resized++);
    stage.scaleMode = StageScaleMode.NO_SCALE;
    stage.align = "TL";
    expect([stage.stageWidth, stage.stageHeight, resized]).toEqual([200, 100, 1]);
    canvas.clientWidth = 300;
    stage._render();
    expect([stage.stageWidth, resized, canvas.width]).toEqual([300, 2, 300]);
  });

  it("stage3Ds cria quatro instâncias uma única vez", () => {
    const stage = new Stage();
    expect(stage.stage3Ds).toHaveLength(4);
    expect(stage.stage3Ds).toBe(stage.stage3Ds);
  });
});
