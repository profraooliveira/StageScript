/** Regressões: pacotes `stagescript.*`, nomes com caixa exata, `with`, padrões de `var`, `colorTransform` e capturas. */
// @ts-ignore -- node só nos testes
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
// @ts-ignore
import { join } from "node:path";
// @ts-ignore
import { tmpdir } from "node:os";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { compileFromFs } from "../src/tooling/compileFromFs";
import { isCaseMismatch } from "../src/loader";
import { Sprite } from "../src/display/Sprite";
import { ColorTransform } from "../src/geom/ColorTransform";
import { getQualifiedClassName } from "../src/utils/getQualifiedClassName";
import { IOError } from "../src/errors/IOError";
import { fakeContext } from "./b-fakes";
import { compile, main, run } from "./f-support";
import { typeFiles as realTypes } from "./tipos";

declare const process: { env: Record<string, string | undefined> };

const tmp: string = mkdtempSync(join(tmpdir(), "sts-regressions-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function project(files: Record<string, string>): string {
  const dir: string = mkdtempSync(join(tmp, "p-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

const source = (imports: string, body = "") => `package {
${imports}
  public class Main extends Sprite {
    public function Main() { ${body} }
  }
}`;

const errors = (files: Record<string, string>) =>
  compile(files, "Main.sts", "esm", { typeFiles: realTypes }).diagnostics.filter((d) => d.severity === "error");

describe("pacotes stagescript.*", { timeout: 60_000 }, () => {
  it("resolve os pacotes nativos, inclusive scene3d sem configuração", () => {
    const code = source(
      `import stagescript.display.*;
  import stagescript.scene3d.View3D;
  import stagescript.utils3D.AGALMiniAssembler;
  import stagescript.html.HtmlSprite;`,
      `var s:stagescript.display.Sprite = new stagescript.display.Sprite(); var v:View3D = new View3D(); var h:stagescript.html.HtmlSprite = null;`,
    );
    expect(errors({ "Main.sts": code })).toEqual([]);
  });

  it.each([
    ["flash.display.Sprite", "stagescript.display.Sprite"],
    ["flash.utils.*", "stagescript.utils.*"],
    ["com.adobe.utils.AGALMiniAssembler", "stagescript.utils3D.AGALMiniAssembler"],
    ["html.HtmlSprite", "stagescript.html.HtmlSprite"],
    ["scene3d.View3D", "stagescript.scene3d.View3D"],
  ])("import %s é erro com linha, coluna e o import equivalente", (missing, replacement) => {
    const code = source(`  import stagescript.display.Sprite;\n  import ${missing};`);
    const found = errors({ "Main.sts": code });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ file: "Main.sts", line: 3, column: 3 });
    expect(found[0]!.message).toContain(`use \`import ${replacement};\``);
  });

  it("o nome de pacote do AS3 no meio do código também é apontado", () => {
    const code = source("  import stagescript.display.Sprite;", "var s:Object = new flash.display.Sprite();");
    const found = errors({ "Main.sts": code });
    expect(found[0]).toMatchObject({ file: "Main.sts", line: 4 });
    expect(found[0]!.message).toContain("use `import stagescript.display.Sprite;`");
  });

  it("pasta `html` do próprio usuário continua valendo", () => {
    const widget = "package html { public class Widget {} }";
    const code = source("  import stagescript.display.Sprite;\n  import html.Widget;", "var w:Widget = new Widget();");
    expect(errors({ "Main.sts": code, "html/Widget.sts": widget })).toEqual([]);
  });

  it("o nome qualificado dos erros do runtime usa stagescript", () => {
    expect(getQualifiedClassName(new IOError())).toBe("stagescript.errors::IOError");
  });
});

describe("nome de arquivo com caixa exata", { timeout: 60_000 }, () => {
  const files = {
    "Enemy.sts": "package { import stagescript.display.Sprite; public class Enemy extends Sprite {} }",
    "Main.sts": source("  import stagescript.display.Sprite;", "var enemy:Enemy = new Enemy(); addChild(enemy);"),
  };

  it("uma variável `enemy` não carrega Enemy.sts como outra classe", () => {
    const result = compileFromFs(join(project(files), "Main.sts"), { typeFiles: realTypes });
    expect(result.diagnostics).toEqual([]);
    expect(result.files.map((f) => f.slice(f.lastIndexOf("/") + 1)).sort()).toEqual(["Enemy.sts", "Main.sts"]);
  });

  it("no navegador, o arquivo que declara outra caixa não vale", () => {
    expect(isCaseMismatch(files["Enemy.sts"], "ENEMY")).toBe(true);
    expect(isCaseMismatch(files["Enemy.sts"], "Enemy")).toBe(false);
    expect(isCaseMismatch("package { public function foo():void {} }", "Foo")).toBe(true);
    expect(isCaseMismatch("package { public class Outra {} }", "Enemy")).toBe(false);
  });
});

describe("linguagem", { timeout: 60_000 }, () => {
  it("`with` é apontado na própria linha e coluna", () => {
    const code = source("  import stagescript.display.Sprite;", "\n      with (graphics) { beginFill(0); }");
    const found = errors({ "Main.sts": code });
    expect(found).toEqual([expect.objectContaining({ line: 5, column: 7 })]);
    expect(found[0]!.message).toContain("`with` não é suportado");
  });

  it("`var` tipada vale o padrão do tipo mesmo sem a declaração ter executado", () => {
    const { log } = run({
      "Main.sts": main(`public function Main() {
        trace(later, n);
        if (false) { var never:int = 5; var n:Number = 1; var b:Boolean = true; var o:Object = {}; var s:String = "x"; }
        trace(never, n, b, o, s);
        var later:int = 9;
        trace(later);
        for each (var item:int in []) {}
        trace(item);
      }`),
    });
    expect(log).toEqual(["0 NaN", "0 NaN false null null", "9", "0"]);
  });
});

describe("colorTransform no desenho 2D", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** `document` cujo canvas devolve um contexto falso com um pixel opaco e um transparente. */
  function fakeDocument() {
    const layer = fakeContext();
    const pixels = new Uint8ClampedArray([100, 100, 100, 255, 0, 0, 0, 0]);
    const written: number[][] = [];
    const canvas = { width: 0, height: 0 };
    Object.assign(layer.ctx, {
      canvas,
      getImageData: () => ({ data: pixels.slice() }),
      putImageData: (image: { data: Uint8ClampedArray }) => written.push([...image.data]),
    });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => layer.ctx }) });
    return { layer, written, canvas };
  }

  function draw(color: ColorTransform | null) {
    const root = new Sprite();
    const child = new Sprite();
    child.graphics.beginFill(0xffffff);
    child.graphics.drawRect(0, 0, 10, 10);
    child.x = 20;
    if (color) child.transform.colorTransform = color;
    root.addChild(child);
    const target = fakeContext();
    Object.assign(target.ctx, { getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 20, f: 0 }) });
    root._renderTree(target.ctx, 1, false);
    return target;
  }

  it("aplica multiplicadores e offsets numa camada e compõe no destino", () => {
    const { layer, written, canvas } = fakeDocument();
    const target = draw(new ColorTransform(0.5, 1, 0, 1, 0, 20, 30, 0));
    expect(written).toEqual([[50, 120, 30, 255, 0, 0, 0, 0]]);
    expect(layer.names()).toContain("fill");
    expect(target.names()).not.toContain("fill");
    expect(target.of("drawImage")).toEqual([[expect.anything(), 16, 0]]);
    expect(canvas).toEqual({ width: 18, height: 14 });
  });

  it("cor sólida usa a composição do canvas, sem ler pixels", () => {
    const { layer, written } = fakeDocument();
    const color = new ColorTransform();
    color.color = 0x336699;
    draw(color);
    expect(written).toEqual([]);
    expect(layer.of("set:globalCompositeOperation")).toContainEqual(["source-in"]);
    expect(layer.of("set:fillStyle")).toContainEqual(["rgb(51, 102, 153)"]);
  });

  it("sem cor ou sem DOM desenha direto", () => {
    expect(draw(null).names()).toContain("fill");
    expect(draw(new ColorTransform(0, 0, 0, 1, 255)).names()).toContain("fill");
  });
});

const CHROME: string = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

describe.skipIf(!existsSync(CHROME))("scripts de captura", { timeout: 60_000 }, () => {
  it("erros de console continuam contando depois de reabrir a página", async () => {
    // @ts-ignore -- script JS sem declarações
    const { browser } = await import("../scripts/capture-hello.mjs");
    const page = await browser();
    try {
      await page.open("data:text/html,<script>console.error('antes')</script>");
      await page.until("document.readyState === 'complete'");
      await page.open("data:text/html,<p>limpa</p>");
      await page.until("!!document.querySelector('p')");
      expect(page.errors().join()).toContain("antes");
    } finally {
      await page.close();
    }
  });
});
