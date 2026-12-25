// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as runtime from "../src/index";
import * as compiler from "../src/compiler";
import {
  createLoader, describeSource, findRootUrl, formatDiagnostic, packagesFromImportMap, rewriteSpecifiers, type LoaderEnv,
} from "../src/loader";
import { typeFiles as tipos } from "./tipos";

let typeFiles: string;
beforeAll(() => {
  typeFiles = JSON.stringify(tipos);
}, 60000);
beforeEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  // o registro de custom elements é do documento: só o último teste o usa de verdade
  vi.spyOn(customElements, "get").mockReturnValue(class extends HTMLElement {});
});

const PAGE = () => new URL(".", document.baseURI).href;

/** Carrega o módulo gerado sem `import()`: os imports do runtime viram parâmetros. */
async function evaluate(code: string): Promise<unknown> {
  const body = code
    .replace(/^import \{([^}]*)\} from "stagescript";/gm, (_, names: string) => `const {${names.replace(/ as /g, ": ")}} = __rt;`)
    .replace(/^export default /m, "return ");
  return new Function("__rt", body)(runtime);
}

function setup(files: Record<string, string>, extra: Partial<LoaderEnv> = {}) {
  const fetched: string[] = [];
  const loadCompiler = vi.fn(async () => compiler);
  const loader = createLoader({
    document,
    baseUrl: "http://cdn.test/dist/",
    typeCheck: true,
    showErrors: true,
    loadCompiler,
    evaluate,
    async fetchText(url) {
      if (url === "http://cdn.test/dist/stagescript-types.json") return typeFiles;
      fetched.push(url.replace(PAGE(), ""));
      return files[url.replace(PAGE(), "")];
    },
    ...extra,
  });
  return { loader, fetched, loadCompiler };
}

const sprite = (name: string, body: string, pack = "", head = "") =>
  `package ${pack} { import stagescript.display.Sprite; ${head} public class ${name} extends Sprite { ${body} } }`;

describe("funções puras", () => {
  it("formata arquivo:linha:coluna - mensagem", () => {
    expect(formatDiagnostic({ file: "a/B.sts", line: 3, column: 7, message: "x", severity: "error" })).toBe("a/B.sts:3:7 - x");
  });
  it("acha a raiz pelo package e o nome da classe", () => {
    const source = "// package nada\npackage game.core {\n public final class Main {} }";
    expect(describeSource(source)).toEqual({ packageName: "game.core", className: "Main" });
    expect(findRootUrl("http://x/src/game/core/Main.sts", source)).toBe("http://x/src/");
    expect(findRootUrl("http://x/outro/Main.sts", source)).toBe("http://x/outro/");
  });
  it("lê o importmap e reescreve especificadores", () => {
    document.head.innerHTML = `<script type="importmap">{"imports":{"three":"/t.js","three/":"/t/","react-dom":"/r.js"}}</script>`;
    expect(packagesFromImportMap(document)).toEqual({ three: "three" });
    const code = `import { Sprite } from "stagescript";\nimport x from "./x.js";\nimport * as t from "three";\n`;
    expect(rewriteSpecifiers(code, "blob:shim", "http://x/p/")).toBe(
      `import { Sprite } from "blob:shim";\nimport x from "http://x/p/x.js";\nimport * as t from "three";\n`,
    );
  });
});

describe("loader", { timeout: 60_000 }, () => {
  it("num servidor sem distinção de caixa, `CSS.sts` que devolve Css.sts não esconde o global `CSS`", async () => {
    document.body.innerHTML = `<html-stage src="Main.sts"></html-stage>`;
    const css = sprite("Css", "");
    const { loader, fetched } = setup({
      "Main.sts": sprite("Main", "public function Main() { addChild(new Css()); } public function escaped():String { return CSS.escape('a'); }"),
      "Css.sts": css,
      "CSS.sts": css,
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await loader.start();
    expect(errors.mock.calls).toEqual([]);
    expect(fetched).toContain("CSS.sts");
  });

  it("acha classe do mesmo pacote quando uma variável tem o nome do pacote", async () => {
    document.body.innerHTML = `<html-stage src="game/Main.sts"></html-stage>`;
    const { loader } = setup({
      "game/Main.sts": sprite("Main", "public function Main() { var game:Entity = new Entity(); addChild(game); }", "game"),
      "game/Entity.sts":
        "package game { import stagescript.display.Sprite; public class Entity extends Sprite implements IThing { public function ping():void {} } }",
      "game/IThing.sts": "package game { public interface IThing { function ping():void; } }",
    });
    const results = await loader.start();
    expect(document.querySelector("[data-sts-errors]")?.textContent ?? "").toBe("");
    (results[0]!.element as any).stsStage._dispose();
  });

  it("compila html-stage, pré-carrega dependências sem sondar membros e liga sts-class", async () => {
    document.body.innerHTML =
      `<html-stage src="game/Main.sts" width="300" height="200" sts-config="sts.config.json"></html-stage>` +
      `<div id="hud" sts-class="ui.Hud"><button id="btn">ok</button></div>`;
    const { loader, fetched } = setup({
      "sts.config.json": `{"frameRate": 48}`,
      "game/Main.sts": sprite(
        "Main",
        "public static var hits:int = 7; private static const COLORS:Array = [1]; public var hero:Hero; " +
          "public function Main() { hero = new Hero(); addChild(hero); hero.name = stagescript.events.Event.ENTER_FRAME; }",
        "game",
      ),
      "game/Hero.sts": sprite("Hero", "", "game"),
      "ui/Hud.sts":
        "package ui { import stagescript.html.HtmlSprite; import stagescript.html.HtmlButton; import stagescript.events.Event; import game.Main; public class Hud extends HtmlSprite {" +
        " public var btn:HtmlButton; public function get hits():int { return Main.hits; } } }",
    });
    const ready = vi.fn();
    document.addEventListener("sts-ready", ready);
    const results = await loader.start();
    const element = document.querySelector("html-stage") as any;

    expect(document.querySelector("[data-sts-errors]")?.textContent ?? "").toBe("");
    expect(results).toHaveLength(1);
    expect(element.stsStage.frameRate).toBe(48);
    expect(element.stsStage.stageWidth).toBe(300);
    expect(runtime.Html.wrap<runtime.HtmlStage>(element).displayStage).toBe(element.stsStage);
    expect(element.stsRoot.hero).toBeInstanceOf(runtime.Sprite);
    const hud = runtime.Html.get("#hud") as any;
    expect(hud.hits).toBe(7);
    expect(hud.btn).toBeInstanceOf(runtime.HtmlButton);
    expect(ready).toHaveBeenCalled();
    expect(fetched.filter((f) => f.endsWith(".sts")).sort()).toEqual(["game/Hero.sts", "game/Main.sts", "ui/Hud.sts"]);
    element.stsStage._dispose();
    runtime.Html.document.frameRate = 60;
  }, 60000);

  it("código inline com data-target", async () => {
    document.body.innerHTML =
      `<div id="host"></div><script type="text/stagescript" data-target="#host">${sprite("Inl", "public var v:int = 5;")}</script>`;
    const { loader } = setup({});
    const [result] = await loader.start();
    expect((result!.root as any).v).toBe(5);
    expect(document.querySelectorAll("#host > canvas")).toHaveLength(1);
    result!.handle!.stop();
  }, 60000);

  it("mostra erros no console e no painel; sts-errors=false desliga o painel", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    document.body.innerHTML = `<html-stage src="Bad.sts"></html-stage>`;
    const files = { "Bad.sts": sprite("Bad", '\npublic function Bad() { var n:int = "a"; }') };
    await setup(files).loader.start();
    const panel = document.querySelector("html-stage [data-sts-errors]")!;
    expect(panel.textContent).toMatch(/^Bad\.sts:2:\d+ - .*not assignable/);
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/^Bad\.sts:2:\d+ - /));

    document.body.innerHTML = `<div id="d"></div><script type="text/stagescript" src="Falta.sts" sts-errors="false"></script>`;
    await setup({}).loader.start();
    expect(document.querySelector("[data-sts-errors]")).toBeNull();
    expect(error).toHaveBeenLastCalledWith("Error: Arquivo não encontrado: Falta.sts");
    error.mockRestore();
  }, 60000);

  it("sts-typecheck=false ignora erros de tipo mas mantém o this implícito", async () => {
    document.body.innerHTML = `<html-stage src="Fast.sts" sts-typecheck="false"></html-stage>`;
    const { loader } = setup({ "Fast.sts": sprite("Fast", 'public function Fast() { var n:int = "7"; x = n; }') });
    const [result] = await loader.start();
    expect((result!.root as any).x).toBe(7);
    result!.handle!.stop();
  }, 60000);

  it(".js pré-compilado não carrega o compilador (esm e iife)", async () => {
    const module = (format: "esm" | "iife") => {
      const source = sprite("Pre", "public var v:int = 3;");
      return compiler.compileProject({
        entry: "Pre.sts", format, typeFiles: JSON.parse(typeFiles), readFile: (p) => (p === "Pre.sts" ? source : undefined),
      }).code;
    };
    document.body.innerHTML = `<html-stage src="pre.js"></html-stage><html-stage src="iife.js"></html-stage>`;
    const { loader, loadCompiler } = setup(
      { "pre.js": module("esm"), "iife.js": `var Pre = ${module("iife")}` },
      { evaluate: async (code) => evaluate(code.replace(/const \{([^}]*)\} = StageScript;/g, "const {$1} = __rt;")) },
    );
    const results = await loader.start();
    expect(results.map((r) => (r.root as any).v)).toEqual([3, 3]);
    expect(loadCompiler).not.toHaveBeenCalled();
    results.forEach((r) => r.handle!.stop());
  }, 60000);

  it("recusa no src e em sts-sources o que não é .sts nem .js, sem buscar o arquivo", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const refused = "extensão não reconhecida; os fontes StageScript terminam em .sts.";
    document.body.innerHTML = `<html-stage src="Velho.as"></html-stage>`;
    const first = setup({ "Velho.as": sprite("Velho", "") });
    await first.loader.start();
    expect(document.querySelector("[data-sts-errors]")?.textContent).toBe(`Error: Velho.as: ${refused}\n`);

    document.body.innerHTML = `<html-stage src="Novo.sts" sts-sources="game/Timer.as"></html-stage>`;
    const second = setup({ "Novo.sts": sprite("Novo", "") });
    await second.loader.start();
    expect(error).toHaveBeenLastCalledWith(`Error: game/Timer.as: ${refused}`);
    expect([...first.fetched, ...second.fetched]).toEqual([]);
  }, 60000);

  it("avisa quando há sts-class e nada na página para carregar a classe", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    document.body.innerHTML = `<div sts-class="ui.Sozinho"></div>`;
    const { loader, fetched } = setup({});
    await loader.start();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toMatch(/sts-class="ui\.Sozinho".*<script type="text\/stagescript".*<html-stage src/);
    expect(fetched).toEqual([]);
  });

  it("não avisa sem sts-class, nem quando há um script ou um palco", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    document.body.innerHTML = `<div></div>`;
    await setup({}).loader.start();
    document.body.innerHTML = `<html-stage src="Um.sts"></html-stage><div sts-class="Um"></div>`;
    const { loader } = setup({ "Um.sts": `package { import stagescript.html.HtmlSprite; public class Um extends HtmlSprite {} }` });
    const again = loader.start();
    await again;
    await loader.start();
    expect(warn).not.toHaveBeenCalled();
  }, 60000);

  it("<html-stage> criado depois reaproveita a classe e para ao sair da página", async () => {
    vi.restoreAllMocks();
    const { loader, loadCompiler, fetched } = setup({ "Dyn.sts": sprite("Dyn", "public var v:int = 9;") });
    await loader.start();
    const add = async () => {
      const element = document.createElement("html-stage") as any;
      element.setAttribute("src", "Dyn.sts");
      document.body.appendChild(element);
      await loader.whenReady();
      return element;
    };
    const first = await add();
    const second = await add();
    expect([first.stsRoot.v, second.stsRoot.v]).toEqual([9, 9]);
    expect(second.stsRoot.constructor).toBe(first.stsRoot.constructor);
    expect(loadCompiler).toHaveBeenCalledTimes(1);
    expect(fetched).toEqual(["Dyn.sts"]);
    first.remove();
    second.remove();
    await Promise.resolve();
    expect(first.stsStage).toBeUndefined();
  }, 60000);
});
