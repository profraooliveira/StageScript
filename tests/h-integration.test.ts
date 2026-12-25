/** Compilador + runtime reais + tipos reais: programas `.sts` compilados e executados. */
// @ts-ignore -- node só nos testes
import { readFileSync } from "node:fs";
// @ts-ignore
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as runtime from "../src/index";
import { compileProject, type CompileOptions } from "../src/compiler";
import { HELPER_NAMES } from "../src/compiler/helpers";
import { typeFiles } from "./tipos";

const fixtures: string = join(import.meta.dirname, "fixtures");

const readFixture = (path: string): string | undefined => {
  try {
    return readFileSync(join(fixtures, path), "utf8");
  } catch {
    return undefined;
  }
};

function compile(sources: Record<string, string> | null, entry = "Main.sts", extra: Partial<CompileOptions> = {}) {
  const readFile = sources ? (p: string) => sources[p] : readFixture;
  return compileProject({ entry, readFile, typeFiles, format: "iife", ...extra });
}

function load(sources: Record<string, string> | null, entry = "Main.sts", extra: Partial<CompileOptions> = {}, scope = {}) {
  const result = compile(sources, entry, extra);
  expect(result.diagnostics).toEqual([]);
  const names = Object.keys(scope);
  return new Function("StageScript", ...names, `return ${result.code}`)(runtime, ...Object.values(scope));
}

afterEach(() => vi.useRealTimers());

describe("runtime", () => {
  it("exporta todos os helpers que o compilador pode importar", () => {
    expect(HELPER_NAMES.filter((n) => (runtime as any)[n] === undefined)).toEqual([]);
  });

  it("há um só registro de classes e uma só Dictionary", () => {
    class Registrada {}
    runtime.__registerClass("h.teste.Registrada", Registrada);
    expect(runtime.getDefinitionByName("h.teste::Registrada")).toBe(Registrada);
    expect(runtime.getQualifiedClassName(new Registrada())).toBe("h.teste::Registrada");
    runtime.registerClass("h.teste.Outra", Registrada);
    expect(runtime.__getDefinitionByName("h.teste.Outra")).toBe(Registrada);
  });
});

describe("programa .sts no palco headless", { timeout: 60_000 }, () => {
  it("desenha, ouve eventos, cria filhos de outro pacote, usa MovieClip, Timer e Dictionary", () => {
    vi.useFakeTimers();
    const Main = load(null, "game/Main.sts");
    const app = runtime.run(Main, null, { width: 320, height: 200 });
    const main = app.root as any;

    expect(main.stageInConstructor).toBe(true);
    expect(main.numChildren).toBe(5);
    expect(main.getBounds(main).width).toBeGreaterThanOrEqual(40);

    app.stage._tick();
    app.stage._tick();
    app.stage._tick();
    expect([main.frames, main.x]).toEqual([3, 12]);
    expect(main.scripted).toEqual(["second:2", "third"]);
    expect([main.clip.currentFrame, main.clip.isPlaying]).toEqual([3, false]);
    main.jump(2);
    expect(main.scripted.at(-1)).toBe("second:2");
    main.jump("off");
    expect(main.clip.currentFrame).toBe(3);

    main.click();
    expect(main.clicks).toBe(1);

    expect(main.describe()).toEqual([
      [0, 10, 21], true, true, true, false, true, 5,
      "game::Main", "game.enemies::Enemy", true, 1, 3, 7, 4294967295, 5, "vidas", 3,
    ]);
    expect(main.totalLives()).toBe(6);
    expect(main.livingNames()).toEqual(["enemy0", "enemy1", "enemy2"]);
    expect(main.kill(1)).toBe(false);
    expect([main.totalLives(), main.livingNames(), main.numChildren]).toEqual([4, ["enemy0", "enemy2"], 4]);

    main.stopMoving();
    app.stage._tick();
    expect([main.frames, main.x]).toEqual([3, 12]);

    vi.advanceTimersByTime(1000);
    expect([main.ticks, main.done]).toEqual([3, true]);
    app.stop();
  });

  it("Dictionary em campo sem `this.`, em parâmetro e em outro objeto", () => {
    const Main = load({
      "Main.sts": `package {
  import stagescript.display.Sprite;
  import stagescript.utils.Dictionary;
  public class Main extends Sprite {
    private var map:Dictionary = new Dictionary();
    public static var shared:Dictionary = new Dictionary();
    public function test():Array {
      var a:Object = {}, b:Sprite = new Sprite();
      map[a] = 1; map[b] = 2;
      shared[a] = "a"; shared[b] = "b";
      return [map[a], map[b], a in map, shared[a], shared[b], read(map, b), count()];
    }
    private function read(d:Dictionary, key:*):* { return d[key]; }
    private function count():int { var n:int = 0; for (var k:* in map) n++; return n; }
  }
}`,
    });
    expect(new Main().test()).toEqual([1, 2, true, "a", "b", 2, 2]);
  });
});

describe("tipos reais", { timeout: 60_000 }, () => {
  const source = (body: string, header = "extends Sprite", imports = "import stagescript.display.Sprite;") => ({
    "Main.sts": `package {
  ${imports}
  public class Main ${header} {
${body}
  }
}`,
  });

  it("erro de tipo aponta a linha do .sts", () => {
    const result = compile(source(`    public function Main() {
      var sprite:Sprite = new Sprite();
      sprite.x = "a";
    }`));
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({ file: "Main.sts", line: 6, severity: "error" });
    expect(result.diagnostics[0]!.message).toContain("number");
  });

  it("html: classe .sts estende HtmlSprite, é registrada e achada pelo registro do runtime", () => {
    const Panel = load(
      {
        "ui/Panel.sts": `package ui {
  import stagescript.html.HtmlSprite;
  import stagescript.html.HtmlButton;
  import stagescript.events.MouseEvent;
  public class Panel extends HtmlSprite {
    public var btnStart:HtmlButton;
    public var count:int;
    public function Panel(element:* = null) {
      super(element);
      addClass("panel");
      addEventListener(MouseEvent.CLICK, onClick);
    }
    private function onClick(e:MouseEvent):void { count++; }
    public function move():Number { x = 10; alpha = 0.5; return x + numChildren; }
  }
}`,
      },
      "ui/Panel.sts",
    );
    expect(runtime.getDefinitionByName("ui.Panel")).toBe(Panel);
    expect(Panel.prototype).toBeInstanceOf(runtime.HtmlSprite);
  });

  it("pacote externo falso: tipos pelos .d.ts e valor pelo global", () => {
    const files: Record<string, string> = {
      "node_modules/fake/package.json": `{"name":"fake","types":"index.d.ts"}`,
      "node_modules/fake/index.d.ts": "export class Widget { size: number; grow(by: number): number; }",
    };
    const external = { packages: { fake: "fake" }, globals: { fake: "Fake" }, resolveTypeFile: (p: string) => files[p] };
    const sources = (body: string) =>
      source(body, "extends Widget", "import fake.Widget;");
    const Fake = { Widget: class { size = 1; grow(by: number) { return (this.size += by); } } };
    const Main = load(sources("    public function test():Number { grow(2); return size; }"), "Main.sts", external, { Fake });
    expect(new Main().test()).toBe(3);
    const wrong = compile(sources(`    public function test():void { grow("x"); }`), "Main.sts", external);
    expect(wrong.diagnostics[0]).toMatchObject({ file: "Main.sts", line: 4, severity: "error" });
  });

  it("declarations: o .d.ts de classes .sts referencia o runtime", () => {
    const result = compile(null, "game/Main.sts", { format: "esm", declarations: true });
    expect(result.diagnostics).toEqual([]);
    expect(result.dts).toContain('from "stagescript"');
  });
});
