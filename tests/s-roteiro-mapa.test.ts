/** Source map: rastro de pilha na linha e coluna do `.sts`. */
// @ts-ignore -- node só nos testes
import { execFileSync } from "node:child_process";
// @ts-ignore
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
// @ts-ignore
import { SourceMap } from "node:module";
// @ts-ignore
import { tmpdir } from "node:os";
// @ts-ignore
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compile } from "./s-roteiro-apoio";

declare const process: { execPath: string };

/** Runtime mínimo: o palco é imediato. */
const PRELUDE = `globalThis.StageScript = {
  Sprite: class { addEventListener(_t, f) { queueMicrotask(f); } removeEventListener() {} },
  __registerClass() {},
  __field(o, n, v) { if (!Object.prototype.hasOwnProperty.call(o, n)) o[n] = v; },
  __script(o, body) { o.addEventListener("addedToStage", body); },
  __bm: (o, n) => o[n].bind(o),
};
process.on("unhandledRejection", (e) => console.log(e.stack));
`;

/** Executa o bundle no Node com `--enable-source-maps` e devolve o que ele imprime. */
function trace(sources: Record<string, string>): string {
  const result = compile(sources);
  expect(result.diagnostics).toEqual([]);
  const dir: string = mkdtempSync(join(tmpdir(), "sts-mapa-"));
  try {
    writeFileSync(join(dir, "runtime.js"), PRELUDE);
    writeFileSync(join(dir, "main.js"), `const Main = ${result.code}new Main();\n//# sourceMappingURL=main.js.map\n`);
    writeFileSync(join(dir, "main.js.map"), result.map!);
    return execFileSync(process.execPath, ["--enable-source-maps", "-r", "./runtime.js", "main.js"], {
      cwd: dir,
      encoding: "utf8",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("source map", () => {
  it("erro depois de um await mostra arquivo, linha e coluna originais", () => {
    const stack = trace({
      "Main.sts": `var n:int = 1;
await Promise.resolve(n);
quebra();

function quebra():void {
  var x:int = 1;
      throw new Error("aqui");
}`,
    });
    expect(stack).toMatch(/Main\.quebra \(.*Main\.sts:7:13\)/);
    expect(stack).toMatch(/__script\$Main \(.*Main\.sts:3:\d+\)/);
  });

  it("instrução solta e valor inicial", () => {
    const initial = trace({ "Main.sts": "await 0;\n\nvar a:int = 1,\n    b:* = JSON.parse('{');" });
    expect(initial).toMatch(/Main\.sts:4:\d+/);
    const loose = trace({ "Main.sts": "await 0;\nvar a:int;\n  JSON.parse('null').x = 1;" });
    expect(loose).toMatch(/Main\.sts:3:\d+/);
  });

  it("vários arquivos: cada linha do bundle aponta o arquivo certo, em esm e iife", () => {
    const sources = {
      "Main.sts": "var c:Coisa = new Coisa();\nc.falhar();",
      "util/Extra.sts": "package util { public class Extra {} }",
      "Coisa.sts": `package {
  import util.Extra;
  public class Coisa extends Extra {
    public function falhar():void {
      throw new Error("coisa");
    }
  }
}`,
    };
    for (const format of ["esm", "iife"] as const) {
      const result = compile(sources, "Main.sts", { format });
      const map = JSON.parse(result.map!);
      expect([...map.sources].sort()).toEqual(result.files.slice().sort());
      const at = (needle: string) => {
        const lines = result.code.split("\n");
        const line = lines.findIndex((l) => l.includes(needle));
        const entry = new SourceMap(map).findEntry(line, lines[line]!.indexOf(needle)) as any;
        return `${entry.originalSource}:${entry.originalLine + 1}:${entry.originalColumn + 1}`;
      };
      expect(at('throw new Error("coisa")')).toBe("Coisa.sts:5:7");
      expect(at("this.c.falhar()")).toBe("Main.sts:2:1");
      expect(result.code).not.toContain("sourceMappingURL");
    }
  });
});
