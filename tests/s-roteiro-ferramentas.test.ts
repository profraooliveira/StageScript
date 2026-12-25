// @vitest-environment happy-dom
/** Roteiros pelas três ferramentas: `stsc`, plugin do Vite e loader, em projeto misto. */
// @ts-ignore -- node só nos testes
import { spawnSync } from "node:child_process";
// @ts-ignore
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
// @ts-ignore
import { SourceMap } from "node:module";
// @ts-ignore
import { tmpdir } from "node:os";
// @ts-ignore
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as compiler from "../src/compiler";
import * as runtime from "../src/index";
import { createLoader } from "../src/loader";
import stagescript from "../src/vite-plugin";
import { typeFiles } from "./s-roteiro-apoio";

const repo: string = join(import.meta.dirname, "..");
const SLOW = { timeout: 60_000 };
const temporary: string[] = [];
afterAll(() => temporary.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** Roteiro de entrada, um roteiro instanciado por ele, uma classe em pasta e `var bola` em `Bola.sts`. */
const PROJECT: Record<string, string> = {
  "Main.sts": `import util.Contador;
var c:Contador = new Contador();
var fase:Fase1 = new Fase1();
var bola:Bola = new Bola();
addChild(fase);
addChild(bola);
var total:int = c.somar(2);
trace("main " + total + " " + fase.nivel);`,
  "Fase1.sts": `var nivel:int = 3;
trace("fase");`,
  "Bola.sts": `var bola:Sprite = new Sprite();
bola.graphics.drawCircle(0, 0, 5);
addChild(bola);`,
  "util/Contador.sts": `package util {
  public class Contador {
    public function somar(n:int):int { return n + 1; }
  }
}`,
};

function project(files: Record<string, string>): string {
  const dir: string = mkdtempSync(join(tmpdir(), "sts-roteiro-"));
  temporary.push(dir);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

/** linha e coluna originais do primeiro `needle` do código, segundo o mapa */
function original(code: string, map: any, needle: string): string {
  const lines = code.split("\n");
  const line = lines.findIndex((l) => l.includes(needle));
  const entry = new SourceMap(map).findEntry(line, lines[line]!.indexOf(needle)) as any;
  return `${entry.originalSource}:${entry.originalLine + 1}`;
}

describe("stsc", SLOW, () => {
  const stsc = (...args: string[]) => spawnSync("node", [join(repo, "bin/stsc.mjs"), ...args], { encoding: "utf8" });

  it("compila o projeto misto; --sourcemap grava o mapa relativo à saída", async () => {
    const dir = project(PROJECT);
    const out = join(dir, "out/main.js");
    const run = stsc(join(dir, "Main.sts"), "-o", out, "--format", "iife", "--sourcemap");
    expect(run.stderr).toBe("");
    const code: string = readFileSync(out, "utf8");
    expect(code.startsWith("var Main = (() => {")).toBe(true);
    expect(code.endsWith("//# sourceMappingURL=main.js.map\n")).toBe(true);
    const map = JSON.parse(readFileSync(`${out}.map`, "utf8"));
    expect([...map.sources].sort()).toEqual(["../Bola.sts", "../Fase1.sts", "../Main.sts", "../util/Contador.sts"]);
    expect(original(code, map, "bola.graphics.drawCircle")).toBe("../Bola.sts:2");

    const log: string[] = [];
    const Main = new Function("StageScript", `${code}; return Main;`)({ ...runtime, trace: (s: string) => log.push(s) });
    const handle = runtime.run(Main, null);
    expect(log).toEqual(["fase", "main 3 3"]);
    handle.stop();
  });

  it("sem --sourcemap a saída não tem comentário nem arquivo de mapa; a opção exige -o", () => {
    const dir = project({ "Main.sts": "trace(1);" });
    const out = join(dir, "main.js");
    expect(stsc(join(dir, "Main.sts"), "-o", out).status).toBe(0);
    expect(readFileSync(out, "utf8")).not.toContain("sourceMappingURL");
    expect(() => readFileSync(`${out}.map`)).toThrow();
    expect(stsc(join(dir, "Main.sts"), "--sourcemap").status).toBe(2);
  });
});

describe("plugin Vite", SLOW, () => {
  it("importa um roteiro e o mapa do bundle final chega ao .sts", async () => {
    // @ts-ignore -- o vite só é necessário aqui
    const { build } = await import("vite");
    const root = project({ ...PROJECT, "entry.js": `import Main from "./Main.sts";\nexport default Main;` });
    const [out] = (await build({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [stagescript({ typeFiles })],
      build: {
        write: false,
        minify: false,
        sourcemap: true,
        lib: { entry: "entry.js", formats: ["es"] },
        rolldownOptions: { external: ["stagescript"] },
      },
    })) as any[];
    const { code, map } = out.output[0];
    expect(original(code, JSON.parse(JSON.stringify(map)), "bola.graphics.drawCircle")).toMatch(/Bola\.sts:2$/);
  });
});

describe("loader", SLOW, () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    vi.spyOn(customElements, "get").mockReturnValue(class extends HTMLElement {});
  });

  const PAGE = () => new URL(".", document.baseURI).href;

  function setup(files: Record<string, string>) {
    const modules: string[] = [];
    const log: string[] = [];
    const loader = createLoader({
      document,
      baseUrl: "http://cdn.test/dist/",
      typeCheck: true,
      showErrors: true,
      loadCompiler: async () => compiler,
      async evaluate(code) {
        modules.push(code);
        const body = code
          .replace(/^import \{([^}]*)\} from "stagescript";/gm, (_, names: string) => `const {${names.replace(/ as /g, ": ")}} = __rt;`)
          .replace(/^export default /m, "return ");
        return new Function("__rt", body)({ ...runtime, trace: (s: string) => log.push(s) });
      },
      async fetchText(url) {
        if (url === "http://cdn.test/dist/stagescript-types.json") return JSON.stringify(typeFiles);
        return files[url.replace(PAGE(), "")];
      },
    });
    return { loader, modules, log };
  }
  const panel = () => document.querySelector("[data-sts-errors]")?.textContent ?? "";

  it("roteiro como arquivo num projeto misto, com o mapa anexado em URL absoluta", async () => {
    document.body.innerHTML = `<html-stage src="Main.sts"></html-stage>`;
    const { loader, modules, log } = setup(PROJECT);
    const results = await loader.start();
    expect(panel()).toBe("");
    expect(log).toEqual(["fase", "main 3 3"]);
    const url = /\/\/# sourceMappingURL=data:application\/json;charset=utf-8,(.*)\n$/.exec(modules[0]!)![1]!;
    const map = JSON.parse(decodeURIComponent(url));
    expect(map.sources).toContain(`${PAGE()}Bola.sts`);
    expect(original(modules[0]!, map, "bola.graphics.drawCircle")).toBe(`${PAGE()}Bola.sts:2`);
    (results[0]!.element as any).stsStage._dispose();
  });

  it("código na própria tag vira Inline1, Inline2... na ordem da página", async () => {
    document.body.innerHTML =
      `<div id="a"></div><div id="b"></div>` +
      `<script type="text/stagescript" data-target="#a">trace("primeiro " + x);</script>` +
      `<script type="text/stagescript" data-target="#b">var n:int = 2;\ntrace("segundo " + n);</script>`;
    const { loader, log } = setup({});
    const results = await loader.start();
    expect(panel()).toBe("");
    expect(log).toEqual(["primeiro 0", "segundo 2"]);
    expect(results.map((r) => runtime.getQualifiedClassName(r.root as object))).toEqual(["Inline1", "Inline2"]);
    results.forEach((r) => r.handle!.stop());
  });

  it("servidor sem distinção de caixa: `var bola` em Bola.sts não faz o arquivo sumir", async () => {
    document.body.innerHTML = `<html-stage src="Bola.sts"></html-stage>`;
    const { loader } = setup({ "Bola.sts": PROJECT["Bola.sts"]!, "BOLA.sts": PROJECT["Bola.sts"]! });
    const results = await loader.start();
    expect(panel()).toBe("");
    expect(results).toHaveLength(1);
    results[0]!.handle!.stop();
  });

  it("erro num roteiro aparece no painel com o arquivo e a linha", async () => {
    document.body.innerHTML = `<html-stage src="Main.sts"></html-stage>`;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { loader } = setup({ "Main.sts": "var a:int = 1;\n  nada(a);" });
    await loader.start();
    expect(panel()).toContain("Main.sts:2:3 - Cannot find name 'nada'.");
  });
});
