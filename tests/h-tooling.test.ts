/** `compileFromFs`, plugin Vite e CLI `stsc` (este roda o build antes). */
// @ts-ignore
import { spawnSync } from "node:child_process";
// @ts-ignore
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
// @ts-ignore
import { join } from "node:path";
// @ts-ignore
import vm from "node:vm";
import { build } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import { compileProject } from "../src/compiler";
import * as runtime from "../src/index";
import { compileFromFs, findRoot, formatDiagnostic } from "../src/tooling/compileFromFs";
import stagescript from "../src/vite-plugin";
// @ts-ignore -- script JS sem declarações
import { generateTypeFiles } from "../scripts/gen-types.mjs";

const repo: string = join(import.meta.dirname, "..");
const fixtures: string = join(repo, "tests/fixtures");
// dentro do pacote, para o import "stagescript" do código gerado resolver nele mesmo
const tmp: string = mkdtempSync(join(repo, "tests/.tmp-"));
const typeFiles: Record<string, string> = generateTypeFiles();
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function project(files: Record<string, string>): string {
  const dir: string = mkdtempSync(join(tmp, "p-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

const BAD = `package {
  import stagescript.display.Sprite;
  public class Main extends Sprite {
    public function Main() { x = "a"; }
  }
}`;

// cada caso sobe um type checker (e a CLI, um processo): bem mais que os 5 s padrão sob carga
const SLOW = { timeout: 60_000 };

describe("compileFromFs", SLOW, () => {
  it("deduz a raiz pelo package", () => {
    expect(findRoot(join(fixtures, "game/Main.sts"))).toBe(fixtures);
    const result = compileFromFs(join(fixtures, "game/Main.sts"), { typeFiles });
    expect(result.diagnostics).toEqual([]);
    expect(result.files).toContain(join(fixtures, "game/enemies/Enemy.sts"));
  });

  it("lê sts.config.json e resolve tipos em node_modules", () => {
    const dir = project({
      "package.json": "{}",
      "sts.config.json": `{ "packages": { "fake": "fake" } }`,
      "node_modules/fake/package.json": `{"name":"fake","types":"index.d.ts"}`,
      "node_modules/fake/index.d.ts": "export declare function twice(n: number): number;",
      "src/Main.sts": `package {
  import fake.twice;
  import stagescript.display.Sprite;
  public class Main extends Sprite {
    public function Main() { x = twice("a"); }
  }
}`,
    });
    const result = compileFromFs(join(dir, "src/Main.sts"), { typeFiles });
    expect(result.diagnostics.map((d) => formatDiagnostic(d, dir))).toEqual([
      expect.stringMatching(/^src\/Main\.sts:5:\d+ - erro: .*string.*number/),
    ]);
  });
});

describe("plugin Vite", SLOW, () => {
  const bundle = (root: string) =>
    build({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [stagescript({ typeFiles })],
      build: {
        write: false,
        minify: false,
        lib: { entry: "entry.js", formats: ["es"] },
        rolldownOptions: { external: ["stagescript"] },
      },
    });

  it("importa .sts como módulo", async () => {
    const root = project({
      "entry.js": `import Main from "./Main.sts";\nexport default Main;`,
      "Main.sts": readFileSync(join(fixtures, "Hello.sts"), "utf8").replaceAll("Hello", "Main"),
    });
    const [out] = (await bundle(root)) as any[];
    expect(out.output[0].code).toContain('from "stagescript"');
    expect(out.output[0].code).toContain("drawCircle");
  });

  it("erro de compilação vira erro do Vite com arquivo e linha", async () => {
    const root = project({ "entry.js": `import Main from "./Main.sts";\nexport default Main;`, "Main.sts": BAD });
    await expect(bundle(root)).rejects.toThrow(/Main\.sts:4:\d+ - erro/);
  });
});

describe("CLI stsc", SLOW, () => {
  const stsc = (...args: string[]) =>
    spawnSync("node", [join(repo, "bin/stsc.mjs"), ...args], { encoding: "utf8" });

  it("esm: gera arquivo e .d.ts, sai com 0 e o resultado executa", async () => {
    const out = join(tmp, "hello.mjs");
    const run = stsc(join(fixtures, "Hello.sts"), "-o", out, "--declarations");
    expect([run.status, run.stderr]).toEqual([0, ""]);
    expect(existsSync(join(tmp, "hello.d.ts"))).toBe(true);
    const { default: Hello } = await import(/* @vite-ignore */ out);
    expect(Hello.name).toBe("Hello");
  });

  it("iife: roda com o stagescript.iife.js do build, sem DOM", () => {
    const out = join(tmp, "game.js");
    const run = stsc(join(fixtures, "game/Main.sts"), "-o", out, "--format", "iife");
    expect([run.status, run.stderr]).toEqual([0, ""]);
    const context = vm.createContext({ console, performance, setTimeout, clearTimeout, setInterval, clearInterval });
    vm.runInContext(readFileSync(join(repo, "dist/stagescript.iife.js"), "utf8"), context);
    vm.runInContext(readFileSync(out, "utf8"), context);
    const result = vm.runInContext(
      "const app = StageScript.run(Main, null); app.stage._tick(); app.root.stopMoving(); app.stop(); app.root.describe()",
      context,
    );
    expect(Array.from(result)).toContain("game.enemies::Enemy");
  });

  it("sai com código != 0 em erro de tipo e não grava; --no-typecheck grava", () => {
    const dir = project({ "Main.sts": BAD });
    const out = join(dir, "main.js");
    const failed = stsc(join(dir, "Main.sts"), "-o", out);
    expect(failed.status).toBe(1);
    expect(failed.stderr).toMatch(/Main\.sts:4:\d+ - erro:/);
    expect(existsSync(out)).toBe(false);
    expect(stsc(join(dir, "Main.sts"), "-o", out, "--no-typecheck").status).toBe(0);
    expect(existsSync(out)).toBe(true);
    expect(stsc().status).toBe(2);
    expect(stsc(join(dir, "Nada.sts")).status).toBe(1);
  });
});

it("o runtime empacotado não arrasta o pacote typescript", () => {
  expect(runtime.__registerClass).toBeTypeOf("function");
  const bundle: string = readFileSync(join(repo, "dist/stagescript.js"), "utf8");
  expect(bundle).not.toContain("createScanner");
});

describe("frameRate do sts.config.json", SLOW, () => {
  const MAIN = `package {
  import stagescript.display.Sprite;
  public class Main extends Sprite {
    public function Main() {}
  }
}`;
  const files = { "package.json": "{}", "sts.config.json": `{"frameRate": 42}`, "Main.sts": MAIN };

  it("stsc grava a taxa no código e o run() a usa; a opção tem precedência", async () => {
    const dir = project(files);
    const out = join(dir, "main.mjs");
    const run = spawnSync("node", [join(repo, "bin/stsc.mjs"), join(dir, "Main.sts"), "-o", out], { encoding: "utf8" });
    expect([run.status, run.stderr]).toEqual([0, ""]);
    const code: string = readFileSync(out, "utf8");
    expect(code).toContain('__frameRate(__m["Main"], 42);');
    const iife = compileFromFs(join(dir, "Main.sts"), { typeFiles, format: "iife" }).code;
    const Main = new Function("StageScript", `return ${iife}`)(runtime);
    const app = runtime.run(Main, null);
    const other = runtime.run(Main, null, { frameRate: 12 });
    expect([app.stage.frameRate, other.stage.frameRate]).toEqual([42, 12]);
    app.stop();
    other.stop();
  });

  it("o plugin Vite aplica a mesma taxa", async () => {
    const root = project({ ...files, "entry.js": `import Main from "./Main.sts";\nexport default Main;` });
    const [out] = (await build({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [stagescript({ typeFiles })],
      build: { write: false, minify: false, lib: { entry: "entry.js", formats: ["es"] }, rolldownOptions: { external: ["stagescript"] } },
    })) as any[];
    expect(out.output[0].code).toMatch(/__frameRate\([^;]*42\)/);
  });
});

it("lottie-web é external nos três builds e não entra em dist/", () => {
  for (const config of ["vite.config.ts", "vite.browser.config.ts", "vite.node.config.ts"]) {
    expect(readFileSync(join(repo, config), "utf8"), config).toContain('external: ["lottie-web"]');
  }
  for (const out of ["dist/stagescript.js", "dist/stagescript.browser.js", "dist/stagescript.iife.js"]) {
    const code: string = readFileSync(join(repo, out), "utf8");
    expect(code.length, out).toBeLessThan(600_000);
    expect(code, out).not.toContain("BMSegmentStartEvent");
  }
});

it("os tipos gerados expõem ao .sts o que entrou por último", SLOW, () => {
  const dir = project({
    "Main.sts": `package {
  import stagescript.display.MovieClip;
  import stagescript.display.Sprite;
  import stagescript.errors.EOFError;
  import stagescript.errors.IOError;
  import stagescript.errors.IllegalOperationError;
  import stagescript.utils.clearInterval;
  import stagescript.utils.clearTimeout;
  import stagescript.utils.setInterval;
  import stagescript.utils.setTimeout;
  import stagescript.html.HtmlMovieClip;
  public class Main extends Sprite {
    public function Main() {
      var video:MovieClip = MovieClip.fromVideo("a.webm", { frameRate: 30 });
      var gif:MovieClip = MovieClip.fromGif("a.gif");
      var lottie:MovieClip = MovieClip.fromLottie("a.json");
      var time:Number = video.currentTime + gif.duration + lottie.currentTime;
      var dom:HtmlMovieClip = new HtmlMovieClip();
      dom.gotoAndStop(1);
      var id:uint = setTimeout(tick, 10, time);
      clearTimeout(id);
      clearInterval(setInterval(tick, 10, 1));
      try {
        throw new IOError("x");
      } catch (e:IOError) {
        trace(e.errorID, new EOFError(), new IllegalOperationError(), new ArgumentError(), new VerifyError());
      }
    }
    private function tick(value:Number):void {}
  }
}`,
  });
  expect(compileFromFs(join(dir, "Main.sts"), { typeFiles }).diagnostics).toEqual([]);
  const published = JSON.parse(readFileSync(join(repo, "dist/stagescript-types.json"), "utf8"));
  expect(compileFromFs(join(dir, "Main.sts"), { typeFiles: published }).diagnostics).toEqual([]);
});

describe("stagescript.utils3D, [Embed] e sts.config.json", SLOW, () => {
  const cls = (body: string, imports = "") => `package {
  import stagescript.display.Sprite;
  ${imports}
  public class Main extends Sprite {
    ${body}
  }
}`;

  it("stagescript.utils3D.* resolve para o runtime (import, curinga e nome qualificado)", () => {
    for (const imports of [
      "import stagescript.utils3D.AGALMiniAssembler; import stagescript.utils3D.PerspectiveMatrix3D;",
      "import stagescript.utils3D.*;",
    ]) {
      const dir = project({ "Main.sts": cls("public var a:AGALMiniAssembler = new AGALMiniAssembler(); public var p:PerspectiveMatrix3D = new stagescript.utils3D.PerspectiveMatrix3D();", imports) });
      const result = compileFromFs(join(dir, "Main.sts"), { typeFiles });
      expect(result.diagnostics).toEqual([]);
      expect(result.code).toMatch(/import \{[^}]*AGALMiniAssembler[^}]*\} from "stagescript"/);
    }
  });

  it("[Embed] vira aviso com a linha", () => {
    const dir = project({ "Main.sts": cls(`[Embed(source="a.png")] private var C:Class;`) });
    expect(compileFromFs(join(dir, "Main.sts"), { typeFiles }).diagnostics).toEqual([
      expect.objectContaining({ line: 5, severity: "warning", message: "[Embed] não é suportado; use Loader/Library" }),
    ]);
  });

  it("sources entra no pacote; globals vale no iife e, com preferGlobals, no loader", () => {
    const dir = project({
      "package.json": "{}",
      "sts.config.json": `{ "sources": ["game/Extra.sts"], "packages": { "fake": "fake" }, "globals": { "fake": "FAKE" } }`,
      "node_modules/fake/package.json": `{"name":"fake","types":"index.d.ts"}`,
      "node_modules/fake/index.d.ts": "export declare function twice(n: number): number;",
      "Main.sts": cls("public function Main() { x = twice(1); }", "import fake.twice;"),
      "game/Extra.sts": "package game { public class Extra {} }",
    });
    const result = compileFromFs(join(dir, "Main.sts"), { typeFiles, format: "iife" });
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain('__registerClass("game.Extra"');
    expect(result.code).toContain("FAKE.twice");
    const options = {
      entry: "Main.sts",
      readFile: (path: string) => (path === "Main.sts" ? cls("public function Main() { x = twice(1); }", "import fake.twice;") : undefined),
      typeFiles,
      typeCheck: false,
      format: "esm" as const,
      packages: { fake: "fake" },
      globals: { fake: "FAKE" },
    };
    expect(compileProject(options).diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(compileProject(options).code).toContain('from "fake"');
    expect(compileProject({ ...options, preferGlobals: true }).code).toContain("const twice = FAKE.twice;");
  });
});

describe("arquivo que não é .sts", SLOW, () => {
  const MAIN = `package { import stagescript.display.Sprite; public class Main extends Sprite {} }`;
  const REFUSED = "extensão não reconhecida; os fontes StageScript terminam em .sts.";

  it("stsc recusa e não grava a saída", () => {
    const dir = project({ "Main.as": MAIN });
    const out = join(dir, "main.js");
    const run = spawnSync("node", [join(repo, "bin/stsc.mjs"), join(dir, "Main.as"), "-o", out], { encoding: "utf8" });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(`Main.as:1:1 - erro: `);
    expect(run.stderr).toContain(REFUSED);
    expect(existsSync(out)).toBe(false);
  });

  it("em `sources` também é recusado", () => {
    const result = compileProject({
      entry: "Main.sts",
      readFile: (path) => (path === "Main.sts" ? MAIN : undefined),
      typeFiles,
      format: "esm",
      sources: ["game/Timer.as"],
    });
    expect(result.code).toBe("");
    expect(result.diagnostics.map((d) => d.message)).toEqual([`game/Timer.as: ${REFUSED}`]);
  });
});
