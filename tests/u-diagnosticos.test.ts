/** Diagnósticos do compilador: cada erro diz o que houve e aponta arquivo e linha. */
import { describe, expect, it } from "vitest";
import { compile, main } from "./f-support";

const SLOW = { timeout: 60_000 };

/** `arquivo:linha mensagem` dos diagnósticos; também confere que há erro quando há mensagem de erro. */
const erros = (sources: Record<string, string>, extra: Parameters<typeof compile>[3] = {}, entry = "Main.sts") =>
  compile(sources, entry, "esm", extra).diagnostics.map((d) => `${d.severity} ${d.file}:${d.line} ${d.message}`);

const classe = (corpo: string) => `package {
  public class Main {
    ${corpo}
  }
}`;

describe("arquivos e imports", SLOW, () => {
  it("entrada que não existe", () => {
    expect(erros({})).toEqual(expect.arrayContaining(["error Main.sts:1 Arquivo não encontrado: Main.sts"]));
  });

  it("a classe pública precisa ter o nome do arquivo", () => {
    expect(erros({ "Main.sts": "package { public class Outra { } }" })).toContain(
      'error Main.sts:1 O arquivo de entrada deve declarar a classe pública "Main".',
    );
  });

  it("import de classe inexistente aponta a linha e o caminho procurado", () => {
    const fonte = `package {
  import jogo.Fantasma;
  public class Main { }
}`;
    expect(erros({ "Main.sts": fonte })).toContain(
      "error Main.sts:2 Classe importada não encontrada: jogo.Fantasma (jogo/Fantasma.sts)",
    );
  });

  it("o pacote React exige uma classe por import", () => {
    const fonte = `package {
  import stagescript.react.*;
  public class Main { }
}`;
    expect(erros({ "Main.sts": fonte }).join("\n")).toMatch(/error Main\.sts:2 Importe as classes de .* uma a uma/);
  });

  it("módulo sem declarações de tipo é só um aviso, e o código sai", () => {
    const fonte = `package {
  import pacote.coisa;
  public class Main { public function Main() { coisa(); } }
}`;
    const result = compile({ "Main.sts": fonte }, "Main.sts", "esm", { packages: { pacote: "pacote" } });
    expect(result.diagnostics.map((d) => [d.severity, d.line, d.message])).toEqual([
      ["warning", 2, 'Módulo "pacote" sem declarações de tipo: tratado como any.'],
    ]);
    expect(result.code).toContain('from "pacote"');
  });

  it("iife com módulo externo pede o nome do global e não emite código", () => {
    const fonte = `package {
  import pacote.coisa;
  public class Main { public function Main() { coisa(); } }
}`;
    const result = compile({ "Main.sts": fonte }, "Main.sts", "iife", { packages: { pacote: "pacote" } });
    expect(result.code).toBe("");
    expect(result.diagnostics.map((d) => d.message)).toContainEqual(expect.stringContaining('globals: { "pacote"'));
    const comGlobal = compile({ "Main.sts": fonte }, "Main.sts", "iife", { packages: { pacote: "pacote" }, globals: { pacote: "Pacote" } });
    expect(comGlobal.code).toContain("Pacote");
  });
});

describe("metadados [Json] e [Transient] no lugar errado", SLOW, () => {
  it.each([
    ["[Json] public static var n:int;", "[Json] não se aplica a static nem const."],
    ["[Json] public const n:int = 1;", "[Json] não se aplica a static nem const."],
    ["[Json] public static function get n():int { return 1; }", "[Json] não se aplica a membro static."],
    ["[Json] public function set n(v:int):void { }", "[Json] em `set` precisa do `get` correspondente."],
    ["[Transient] public function f():void { }", "[Json] e [Transient] só valem para campos, get/set e classes."],
  ])("%s", (membro, mensagem) => {
    expect(erros({ "Main.sts": classe(`\n${membro}`) })).toContain(`error Main.sts:4 ${mensagem}`);
  });

  it("os mesmos membros sem metadado compilam", () => {
    const corpo = "public static var n:int; public const m:int = 1; public function f():void { }";
    expect(erros({ "Main.sts": classe(corpo) })).toEqual([]);
  });
});

describe("tipos na linguagem", SLOW, () => {
  it("o erro de tipo dentro de um método aponta a linha dele", () => {
    const [primeiro] = erros({ "Main.sts": main("public function f():void {\nvar s:String = 1;\n}") });
    expect(primeiro).toMatch(/^error Main\.sts:7 .*number.*string/);
  });
});
