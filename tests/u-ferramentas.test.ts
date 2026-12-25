/** `stsc` e o plugin do Vite rodando no próprio processo: os caminhos de erro, com a mensagem de cada um. */
// @ts-ignore
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
// @ts-ignore
import { tmpdir } from "node:os";
// @ts-ignore
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import stagescript from "../src/vite-plugin";

declare const process: any;
const SLOW = { timeout: 60_000 };

const projeto = (arquivos: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), "sts-ferr-"));
  for (const [nome, texto] of Object.entries(arquivos)) writeFileSync(join(dir, nome), texto);
  return dir;
};
const BOA = `package { import stagescript.display.Sprite; public class Main extends Sprite { } }`;
const RUIM = `package { import stagescript.display.Sprite; public class Main extends Sprite { public var n:Number = "a"; } }`;

let chamada = 0;
/** Executa bin/stsc.mjs como se viesse do terminal. */
async function stsc(...args: string[]) {
  const saida: string[] = [];
  const erros: string[] = [];
  let codigo: number | undefined;
  const argv = process.argv;
  const exitCode = process.exitCode;
  process.argv = ["node", "stsc", ...args];
  const espioes = [
    vi.spyOn(console, "log").mockImplementation((m) => void saida.push(String(m))),
    vi.spyOn(console, "error").mockImplementation((m) => void erros.push(String(m))),
    vi.spyOn(process.stdout, "write").mockImplementation(((m: string) => (saida.push(m), true)) as any),
    vi.spyOn(process, "exit").mockImplementation(((c: number) => {
      codigo = c;
      throw new Error("exit");
    }) as any),
  ];
  try {
    // cada consulta diferente é uma execução nova do script
    await import(/* @vite-ignore */ `../bin/stsc.mjs?chamada=${++chamada}`);
    codigo = process.exitCode;
  } catch (error) {
    if ((error as Error).message !== "exit") throw error;
  } finally {
    process.argv = argv;
    process.exitCode = exitCode;
    espioes.forEach((e) => e.mockRestore());
  }
  return { codigo, saida: saida.join("\n"), erros: erros.join("\n") };
}

describe("stsc: argumentos", () => {
  it("--help mostra o uso e sai com 0", async () => {
    const r = await stsc("--help");
    expect([r.codigo, r.saida]).toEqual([0, expect.stringContaining("uso: stsc")]);
  });

  it.each([
    [[], "uso: stsc"],
    [["a.sts", "b.sts"], "uso: stsc"],
    [["--nao-existe"], "uso: stsc"],
    [["a.sts", "--format", "cjs"], "formato inválido: cjs"],
    [["a.sts", "--declarations"], "--declarations precisa de -o"],
    [["a.sts", "--sourcemap"], "--sourcemap precisa de -o"],
  ])("%j é recusado com código 2", async (args, mensagem) => {
    const r = await stsc(...args);
    expect([r.codigo, r.erros]).toEqual([2, expect.stringContaining(mensagem)]);
  });
});

describe("stsc: compilação", SLOW, () => {
  it("sem -o escreve o JavaScript na saída padrão", async () => {
    const r = await stsc(join(projeto({ "Main.sts": BOA }), "Main.sts"));
    expect([r.codigo, r.erros]).toEqual([0, ""]);
    expect(r.saida).toContain("class Main extends Sprite");
  });

  it("grava iife numa variável com o nome da classe, source map relativo e declarações", async () => {
    const dir = projeto({ "Main.sts": BOA });
    const saida = join(dir, "out", "app.js");
    const r = await stsc(join(dir, "Main.sts"), "-o", saida, "--format", "iife", "--sourcemap", "--declarations", "--sts-types");
    expect(r.codigo).toBe(0);
    expect(readFileSync(saida, "utf8")).toMatch(/^var Main = [\s\S]*sourceMappingURL=app\.js\.map\n$/);
    expect(JSON.parse(readFileSync(`${saida}.map`, "utf8")).sources).toEqual(["../Main.sts"]);
    expect(readFileSync(join(dir, "out", "app.d.ts"), "utf8")).toContain("Main");
    expect(readFileSync(join(dir, "Main.d.sts.ts"), "utf8")).toContain("Main");
  });

  it("com erro de tipo sai com 1, mostra o diagnóstico e não grava nada", async () => {
    const dir = projeto({ "Main.sts": RUIM });
    const r = await stsc(join(dir, "Main.sts"), "-o", join(dir, "app.js"));
    expect([r.codigo, existsSync(join(dir, "app.js"))]).toEqual([1, false]);
    expect(r.erros).toContain("Main.sts:1:");
  });

  it("falha inesperada vira mensagem 'stsc:' e código 1", async () => {
    const dir = projeto({ "Main.sts": BOA, arquivo: "" });
    const r = await stsc(join(dir, "Main.sts"), "-o", join(dir, "arquivo", "app.js"));
    expect([r.codigo, r.erros]).toEqual([1, expect.stringContaining("stsc: ")]);
  });
});

describe("plugin do Vite: ganchos", SLOW, () => {
  const plugin = () => stagescript() as any;
  const contexto = () => {
    const avisos: string[] = [];
    const vigiados: string[] = [];
    return {
      avisos,
      vigiados,
      warn: (m: string) => avisos.push(m),
      addWatchFile: (f: string) => vigiados.push(f),
      error: (e: any) => {
        throw Object.assign(new Error(typeof e === "string" ? e : e.message), { loc: e.loc });
      },
    };
  };

  it("ignora o que não é .sts e os imports ?raw, ?url e ?inline", () => {
    for (const id of ["a.ts", "a.sts?raw", "a.sts?v=1&url", "a.sts?inline"]) {
      expect(plugin().load.call(contexto(), id)).toBeNull();
    }
  });

  it("repassa avisos do compilador e erros com arquivo, linha e coluna base 0", () => {
    const dir = projeto({ "Main.sts": `package { import stagescript.display.Sprite; public class Main extends Sprite { [Embed(source="a")] public var a:Class; } }` });
    const ctx = contexto();
    plugin().load.call(ctx, join(dir, "Main.sts"));
    expect(ctx.avisos).toEqual([expect.stringContaining("[Embed] não é suportado")]);

    const ruim = projeto({ "Main.sts": RUIM });
    let erro: any;
    try {
      plugin().load.call(contexto(), join(ruim, "Main.sts"));
    } catch (e) {
      erro = e;
    }
    expect(erro.loc).toEqual({ file: join(ruim, "Main.sts"), line: 1, column: RUIM.indexOf("n:Number") });
  });

  it("um .sts salvo invalida os módulos .sts e recarrega a página no cliente", () => {
    const invalidados: string[] = [];
    const enviados: unknown[] = [];
    const ambiente = {
      name: "client",
      moduleGraph: {
        idToModuleMap: new Map([["/p/A.sts", "A"], ["/p/B.ts", "B"], ["/p/C.sts?x", "C"]]),
        invalidateModule: (m: string) => invalidados.push(m),
      },
      hot: { send: (m: unknown) => enviados.push(m) },
    };
    const gancho = (file: string) => plugin().hotUpdate.call({ environment: ambiente }, { file, timestamp: 1 });
    expect(gancho("/p/estilo.css")).toBeUndefined();
    expect(invalidados).toEqual([]);
    expect(gancho("/p/sts.config.json")).toEqual([]);
    expect(invalidados).toEqual(["A", "C"]);
    expect(enviados).toEqual([{ type: "full-reload" }]);

    // nos demais ambientes (ssr) os módulos são invalidados, sem pedir recarga
    invalidados.length = 0;
    enviados.length = 0;
    ambiente.name = "ssr";
    expect(gancho("/p/A.sts")).toEqual([]);
    expect(invalidados).toEqual(["A", "C"]);
    expect(enviados).toEqual([]);
  });
});
