/** Imports implícitos e saída byte a byte dos arquivos com `package`. */
// @ts-ignore -- node só nos testes
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
// @ts-ignore
import { tmpdir } from "node:os";
// @ts-ignore
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { IMPLICIT_EXCEPTIONS, OPTIONAL_IMPORTS } from "../src/compiler/implicit";
import { createEnvironment, runtimeExports } from "../src/compiler/host";
import { compileFromFs } from "../src/tooling/compileFromFs";
import { compile, errors, start, typeFiles, runtime } from "./s-roteiro-apoio";

const repo: string = join(import.meta.dirname, "..");
const esm = (sources: Record<string, string>, entry = "Main.sts") => {
  const result = compile(sources, entry, { format: "esm", declarations: true });
  expect(result.diagnostics).toEqual([]);
  return { ...result, dts: result.dts!, imported: imported(result.code) };
};
/** nomes que o bundle pede ao runtime */
const imported = (code: string): string[] => /^import \{ (.*) \} from "stagescript";$/m.exec(code)?.[1]!.split(", ").sort() ?? [];

const pack = (body: string, header = "extends Sprite") => `package { public class Main ${header} {\n${body}\n} }`;

describe("imports implícitos", () => {
  it("nomes de cada pacote resolvem sem import, em classe e em roteiro", () => {
    const names = [
      "Sprite", "MovieClip", "Event", "MouseEvent", "TextField", "TextFormat", "Point", "Matrix3D", "Timer",
      "BitmapData", "Sound", "Keyboard", "SharedObject", "Json", "HtmlSprite", "Context3D", "View3D", "Mesh",
      "AGALMiniAssembler",
    ];
    const list = `var all:Array = [${names.join(", ")}];`;
    expect(esm({ "Main.sts": pack(`public function f():void { ${list} }`) }).imported).toEqual(
      expect.arrayContaining(names),
    );
    const { main } = start({ "Main.sts": list });
    expect(main.all).toEqual(names.map((n) => (runtime as any)[n]));
  });

  it("Event sem import é o do runtime; o do navegador fica em window.Event", () => {
    // no Node não há `window`
    (globalThis as any).window = globalThis;
    const { main, log } = start({
      "Main.sts": `addEventListener(Event.ENTER_FRAME, function(e:Event):void { trace(e.type); });
dispatchEvent(new Event(Event.ENTER_FRAME));
var dom:* = window.Event;`,
    });
    expect(log).toEqual(["enterFrame"]);
    expect(main.dom).toBe(globalThis.Event);
    expect(main.dom).not.toBe(runtime.Event);
    delete (globalThis as any).window;
  });

  it("temporizadores continuam os do navegador; run e registerClass não são implícitos", () => {
    const result = esm({ "Main.sts": pack("public function f():void { setTimeout(f, 1); clearInterval(0); }") });
    expect(result.imported).not.toContain("setTimeout");
    expect(result.imported).not.toContain("clearInterval");
    expect(errors({ "Main.sts": "run(null);" })[0]).toContain("Cannot find name 'run'");
  });

  it("import explícito redundante continua válido", () => {
    const { imported: names } = esm({
      "Main.sts": `package {
  import stagescript.display.Sprite;
  import stagescript.display.*;
  public class Main extends Sprite { public var s:Sprite = new Sprite(); }
}`,
    });
    expect(names).toContain("Sprite");
  });

  it("o nome do projeto vence, e o do runtime segue acessível", () => {
    const Timer = "package { public class Timer { public function quem():String { return 'meu'; } } }";
    const { log } = start({
      "Main.sts": `trace(new Timer().quem());
trace(new stagescript.utils.Timer(10).delay);`,
      "Timer.sts": Timer,
    });
    expect(log).toEqual(["meu", "10"]);
    const explicit = start({
      "Main.sts": "import stagescript.utils.Timer;\ntrace(new Timer(20).delay);",
      "Timer.sts": Timer,
    });
    expect(explicit.log).toEqual(["20"]);
  });

  it("o que o arquivo declara no topo não colide com o runtime", () => {
    expect(errors({ "Point.sts": "package { public function Point():int { return 1; } }" }, "Point.sts")).toEqual([]);
    expect(errors({ "Timer.sts": "trace(1);" }, "Timer.sts")).toEqual([]);
    expect(errors({ "Main.sts": "var Mouse:int = 1;\ntrace(Mouse);" })).toEqual([]);
    expect(
      errors({ "Main.sts": `${pack("public var p:Point = new Point();")}\nclass Point { public var z:int; }` }),
    ).toEqual([]);
  });

  it("react e signalr exigem import, e o erro diz qual", () => {
    expect(errors({ "Main.sts": pack("", "extends Component") })[0]).toContain("Falta `import stagescript.react.Component;`.");
    expect(errors({ "Main.sts": "var c:* = new SignalRClient(null);" })[0]).toContain(
      "Falta `import stagescript.net.SignalRClient;`.",
    );
  });

  it.each(Object.keys(OPTIONAL_IMPORTS))("o import que o erro sugere para %s compila", (name) => {
    const use = `trace(${name});`;
    const message = errors({ "Main.sts": use })[0]!;
    const suggested = /Falta `(import [\w.]+;)`\.$/.exec(message)?.[1];
    expect(suggested, message).toBeDefined();
    // como módulo ES: react e signalr são módulos à parte, que no iife pediriam um global
    expect(compile({ "Main.sts": `${suggested}\n${use}` }, "Main.sts", { format: "esm" }).diagnostics).toEqual([]);
  });

  /** o erro não sugere nada para estes: o caminho é o que o guia ensina (`run` e `registerClass` não têm pacote) */
  const documented: Record<string, string> = {
    setTimeout: "stagescript.utils.setTimeout",
    setInterval: "stagescript.utils.setInterval",
    clearTimeout: "stagescript.utils.clearTimeout",
    clearInterval: "stagescript.utils.clearInterval",
    ImageDecoder: "stagescript.scene3d.ImageDecoder",
    run: "stagescript.run",
    registerClass: "stagescript.utils.registerClass",
  };

  it.each([...IMPLICIT_EXCEPTIONS])("%s, fora dos implícitos, compila com o import pelo nome", (name) => {
    const use = name === "ImageDecoder" ? "var valor:ImageDecoder = null;\ntrace(valor);" : `trace(${name});`;
    expect(errors({ "Main.sts": `import ${documented[name]};\n${use}` })).toEqual([]);
  });

  it("o que não é referenciado não entra no bundle, nem citado em comentário", () => {
    const { imported: names } = esm({ "Main.sts": "// Mouse Timer Point\nvar texto:String = 'Sound';\nvar o:* = { Keyboard: 1 };" });
    expect(names).toEqual(["Sprite", "__field", "__registerClass", "__script"]);
  });

  it("usado só como tipo: fica fora do código e entra no .d.ts, que o tsc aceita", () => {
    const result = esm({ "Main.sts": pack("public var p:Point;\npublic function f(e:Event):TextField { return null; }") });
    expect(result.imported).not.toContain("Point");
    expect(result.imported).not.toContain("TextField");
    for (const name of ["Point", "Event", "TextField", "Sprite"]) {
      expect(result.dts).toContain(`import ${name} = __ext0.${name};`);
    }
    const dir: string = mkdtempSync(join(tmpdir(), "sts-dts-"));
    try {
      writeFileSync(join(dir, "main.d.ts"), result.dts);
      const program = ts.createProgram([join(dir, "main.d.ts")], {
        noEmit: true,
        types: [],
        // as libs do próprio TypeScript não são o que este teste verifica
        skipDefaultLibCheck: true,
        paths: { stagescript: [join(repo, "dist/types/index.d.ts")] },
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
      });
      expect(ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("nomes do runtime", () => {
  const env = createEnvironment({ typeFiles, runtimeModule: "stagescript" });
  const exported = runtimeExports(env, "stagescript");

  it("o runtime não exporta dois nomes curtos iguais", () => {
    const program = ts.createProgram([join(repo, "src/index.ts")], {
      noEmit: true,
      types: [],
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    });
    const checker = program.getTypeChecker();
    const names: string[] = [];
    for (const s of program.getSourceFile(join(repo, "src/index.ts"))!.statements) {
      if (!ts.isExportDeclaration(s)) continue;
      if (s.exportClause && ts.isNamedExports(s.exportClause)) {
        names.push(...s.exportClause.elements.map((e) => e.name.text));
      } else {
        const target = checker.getSymbolAtLocation(s.moduleSpecifier!)!;
        names.push(...checker.getExportsOfModule(target).map((e) => e.name));
      }
    }
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    expect(exported.has("View3D")).toBe(true);
  });

  it("a lista de nomes iguais a globais do navegador é exatamente esta", () => {
    const lib = (name: string) => `/lib/${name}`;
    const files = new Map<string, string>([["/vazio.ts", ""]]);
    for (const [name, text] of Object.entries(typeFiles)) if (name.startsWith("lib.")) files.set(lib(name), text);
    const host: ts.CompilerHost = {
      getSourceFile: (f, v) => (files.has(f) ? ts.createSourceFile(f, files.get(f)!, v) : undefined),
      getDefaultLibFileName: () => lib("lib.d.ts"),
      getDefaultLibLocation: () => "/lib",
      writeFile: () => {},
      getCurrentDirectory: () => "/",
      getCanonicalFileName: (f) => f,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => "\n",
      fileExists: (f) => files.has(f),
      readFile: (f) => files.get(f),
    };
    const program = ts.createProgram(["/vazio.ts"], { lib: ["lib.es2022.d.ts", "lib.dom.d.ts"], types: [] }, host);
    const globals = new Set(
      program
        .getTypeChecker()
        .getSymbolsInScope(program.getSourceFile("/vazio.ts")!, ts.SymbolFlags.Value | ts.SymbolFlags.Type)
        .map((s) => s.name),
    );
    const clashes = [...exported.keys()].filter((n) => globals.has(n) && !n.startsWith("__")).sort();
    // helpers da linguagem, nunca importados pelo nome
    const helpers = new Set(["Dictionary", "int", "uint", "trace"]);
    expect(clashes.filter((n) => !helpers.has(n))).toEqual(
      [
        "ErrorEvent", "Event", "FocusEvent", "ImageDecoder", "KeyboardEvent", "MouseEvent", "ProgressEvent", "TextEvent",
        "clearInterval", "clearTimeout", "setInterval", "setTimeout",
      ].sort(),
    );
    expect(clashes.filter((n) => IMPLICIT_EXCEPTIONS.has(n))).toHaveLength(5);
  });
});

describe("saída de referência das demos", () => {
  const fixtures = join(repo, "tests/fixtures/saida-de-referencia");
  type Entry = string | { entry: string; packages?: Record<string, string> };
  const entries = Object.entries(JSON.parse(readFileSync(join(fixtures, "entradas.json"), "utf8")) as Record<string, Entry>);
  const build = (item: Entry) => {
    const { entry, packages } = typeof item === "string" ? { entry: item, packages: undefined } : item;
    const result = compileFromFs(join(repo, entry), { format: "esm", declarations: true, packages, typeFiles });
    expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    return result;
  };

  it.each(entries)("%s: saída idêntica byte a byte à de referência", (name, item) => {
    const result = build(item);
    expect(result.code).toBe(readFileSync(join(fixtures, `${name}.js.txt`), "utf8"));
    expect(result.dts).toBe(readFileSync(join(fixtures, `${name}.dts.txt`), "utf8"));
  });

  it.each(entries)("%s: os nomes implícitos geram um bundle do mesmo tamanho e com os mesmos nomes que os import explícitos", (name, item) => {
    const { entry, packages } = typeof item === "string" ? { entry: item, packages: undefined } : item;
    const full = build(item);
    const root: string = full.root;
    const file = join(repo, entry).slice(root.length + 1);
    let removed = 0;
    const bare = compile({}, file, {
      format: "esm",
      declarations: true,
      packages,
      resolveTypeFile: (path) => readText(join(repo, path)),
      readFile: (path) => {
        const text = readText(join(root, path));
        return text?.replace(/^[ \t]*import stagescript\.(?!react\.|signalr\.)[\w.]+;[^\n]*\n/gm, () => (removed++, ""));
      },
    });
    expect(bare.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    // o `Contador.sts` só importa de stagescript/react
    if (name !== "react-contador") expect(removed).toBeGreaterThan(0);
    expect(bare.code.length).toBe(full.code.length);
    expect(bare.dts!.length).toBe(full.dts!.length);
    expect(imported(bare.code)).toEqual(imported(full.code));
  });
});

function readText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}
