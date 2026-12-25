import { afterEach, describe, expect, it, vi } from "vitest";
import * as sts from "../src/index";

const NAMES = [
  "Event", "EventDispatcher", "MouseEvent", "KeyboardEvent", "TimerEvent", "Point", "Rectangle", "Matrix", "Matrix3D",
  "Vector3D", "Timer", "getTimer", "Dictionary", "getDefinitionByName", "getQualifiedClassName", "registerClass",
  "Keyboard", "Mouse", "Stage", "Sprite", "Shape", "MovieClip", "SimpleButton", "Graphics", "Bitmap", "BitmapData",
  "Library", "Loader", "Stage3D", "StageDisplayState", "StageScaleMode", "StageAlign", "Context3D",
  "Context3DProgramType", "Context3DVertexBufferFormat", "Texture", "CubeTexture", "AGALMiniAssembler",
  "PerspectiveMatrix3D", "TextField", "TextFormat", "Sound", "SoundMixer", "URLLoader", "URLRequest",
  "URLRequestMethod", "URLVariables", "SharedObject", "SharedObjectFlushStatus", "navigateToURL", "Html",
  "HtmlObject", "HtmlSprite", "HtmlStage", "HtmlComponent", "HtmlEvent", "HtmlMedia", "run",
] as const;

describe("barrel", () => {
  afterEach(() => vi.useRealTimers());

  it("exporta os principais símbolos em node", () => {
    const missing = NAMES.filter((name) => sts[name] === undefined);
    expect(missing).toEqual([]);
  });

  it("run headless: cria o palco, adiciona a document class, roda o laço e para", () => {
    vi.useFakeTimers();
    let frames = 0;
    let addedToStage = 0;
    let inConstructor: unknown[] = [];
    class Child extends sts.Sprite {}
    class Main extends sts.Sprite {
      child = new Child();
      constructor() {
        super();
        inConstructor = [this.stage, this.root, this.child.stage, this.stage?.stageWidth];
        this.addEventListener(sts.Event.ADDED_TO_STAGE, () => addedToStage++);
        this.addEventListener(sts.Event.ENTER_FRAME, () => frames++);
      }
    }
    const app = sts.run(Main, null, { frameRate: 50, width: 320, height: 200 });
    expect(inConstructor).toEqual([app.stage, app.root, null, 320]);
    expect(app.root.parent).toBe(app.stage);
    expect(app.root.root).toBe(app.root);
    expect(addedToStage).toBe(1);
    vi.advanceTimersByTime(200);
    expect(frames).toBeGreaterThanOrEqual(5);
    app.stop();
    const stopped = frames;
    vi.advanceTimersByTime(200);
    expect(frames).toBe(stopped);
    app.stage.removeChild(app.root);
    expect(app.root.stage).toBeNull();
    expect(new sts.Sprite().stage).toBeNull();
  });

  it("seletor sem documento é erro claro", () => {
    expect(() => sts.run(sts.Sprite, "#stage")).toThrow(/documento/);
  });
});
