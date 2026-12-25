import { afterEach, describe, expect, it, vi } from "vitest";
import { Stage3D } from "../src/display/Stage3D";
import { ErrorEvent } from "../src/events/ErrorEvent";
import { Event } from "../src/events/Event";

describe("Stage3D", () => {
  afterEach(() => vi.useRealTimers());

  it("construir não tem efeito; sem canvas despacha erro de forma assíncrona", () => {
    vi.useFakeTimers();
    const stage = { _canvas: null, _transparentBackground: false } as any;
    const stage3D = new Stage3D(stage);
    let errors = 0;
    stage3D.addEventListener(ErrorEvent.ERROR, () => errors++);
    stage3D.requestContext3D();
    expect(errors).toBe(0);
    vi.runAllTimers();
    expect(errors).toBe(1);
    expect(stage3D.context3D).toBeNull();
    expect(stage._transparentBackground).toBe(false);
    expect(() => stage3D.requestContext3D("gpu")).toThrow();
  });
});

describe("Stage3D com canvas", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const element = () => ({
    dataset: {} as Record<string, string>,
    style: {} as Record<string, string>,
    width: 640, height: 480, clientWidth: 640, clientHeight: 480,
    offsetLeft: 10, offsetTop: 20, clientLeft: 0, clientTop: 0,
    previousElementSibling: null as any,
    addEventListener() {},
  });

  it("cria o canvas WebGL atrás do 2D e despacha context3DCreate", () => {
    vi.useFakeTimers();
    const gl = new Proxy({} as any, {
      get: (t, p: string) => (/^[A-Z0-9_]+$/.test(p) ? 1 : (t[p] ??= () => undefined)),
    });
    const glCanvas = { ...element(), getContext: () => gl };
    vi.stubGlobal("document", { createElement: () => glCanvas });
    const inserted: unknown[] = [];
    const main = { ...element(), parentNode: { insertBefore: (a: unknown, b: unknown) => inserted.push(a, b) } };
    const stage = { _canvas: main, _transparentBackground: false, stageWidth: 640, stageHeight: 480, stage3Ds: [] as Stage3D[] };
    const stage3D = new Stage3D(stage as any);
    stage.stage3Ds.push(stage3D);
    let created = 0;
    stage3D.addEventListener(Event.CONTEXT3D_CREATE, () => created++);
    stage3D.requestContext3D();
    expect(created).toBe(0);
    vi.runAllTimers();
    expect(created).toBe(1);
    expect(inserted).toEqual([glCanvas, main]);
    expect(stage._transparentBackground).toBe(true);
    expect(main.style.position).toBe("relative");
    stage3D.x = 5;
    stage3D.context3D!.configureBackBuffer(320, 240, 0);
    expect([glCanvas.style.left, glCanvas.style.width]).toEqual(["15px", "320px"]);
    stage3D.visible = false;
    expect(glCanvas.style.display).toBe("none");
  });

  it("sobre um canvas 2D fixo, o canvas WebGL também é fixo", () => {
    const gl = new Proxy({} as any, {
      get: (t, p: string) => (/^[A-Z0-9_]+$/.test(p) ? 1 : (t[p] ??= () => undefined)),
    });
    const glCanvas = { ...element(), getContext: () => gl };
    vi.useFakeTimers();
    vi.stubGlobal("document", { createElement: () => glCanvas });
    const main = { ...element(), style: { position: "fixed" } as Record<string, string>, parentNode: { insertBefore() {} } };
    const stage = { _canvas: main, _transparentBackground: false, stageWidth: 640, stageHeight: 480, stage3Ds: [] as Stage3D[] };
    const stage3D = new Stage3D(stage as any);
    stage.stage3Ds.push(stage3D);
    stage3D.requestContext3D();
    expect(glCanvas.style.position).toBe("fixed");
    expect(main.style.position).toBe("fixed");
  });
});
