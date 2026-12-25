/** Modo roteiro: mensagens, linhas e colunas dos erros. */
import { describe, expect, it } from "vitest";
import { errors } from "./s-roteiro-apoio";

const one = (source: string, extra: Record<string, string> = {}): string => {
  const list = errors({ "Main.sts": source, ...extra });
  expect(list).toHaveLength(1);
  return list[0]!;
};

describe("erros no roteiro", () => {
  it("class e interface mandam mover para arquivo próprio", () => {
    expect(one("var a:int;\nclass Bola {}")).toBe(
      "Main.sts:2:1 Um roteiro não declara `class`: mova para um arquivo próprio ou envolva este em package { }.",
    );
    expect(one("public class Main {}")).toMatch(/^Main\.sts:1:8 Um roteiro não declara `class`/);
    expect(one("interface IBola {}")).toMatch(/^Main\.sts:1:1 Um roteiro não declara `interface`/);
  });

  it.each(["public var a:int;", "private function f():void {}", "static var a:int;", "final function f():void {}"])(
    "modificador: %s",
    (line) => {
      expect(one(`trace(1);\n${line}`)).toBe(
        "Main.sts:2:1 Modificadores e get/set só valem em classe: envolva o arquivo em package { }.",
      );
    },
  );

  it("get e set", () => {
    expect(errors({ "Main.sts": "function get nome():String { return 'a'; }" })[0]).toBe(
      "Main.sts:1:1 Modificadores e get/set só valem em classe: envolva o arquivo em package { }.",
    );
    expect(errors({ "Main.sts": "function get(n:int):int { return n; }\ntrace(get(1));" })).toEqual([]);
  });

  it.each(["var constructor:int = 1;", "function constructor():void {}"])("nome reservado: %s", (line) => {
    expect(one(line)).toMatch(/^Main\.sts:1:\d+ "constructor" é reservado: use outro nome\.$/);
  });

  it("import depois da primeira instrução", () => {
    expect(one("trace(1);\n  import stagescript.display.MovieClip;")).toBe(
      "Main.sts:2:3 `import` precisa vir antes das instruções do roteiro.",
    );
  });

  it("desestruturação, type e enum", () => {
    expect(one("var {a, b} = {a: 1, b: 2};")).toBe("Main.sts:1:5 Desestruturação só vale dentro de função.");
    expect(one("trace(1);\ntype Par = number;")).toMatch(/^Main\.sts:2:1 `type`, `enum`/);
  });

  it("erro de tipo em instrução, campo, função e base aponta linha e coluna originais", () => {
    expect(one("var a:int = 1;\n  semNome(a);")).toBe("Main.sts:2:3 Cannot find name 'semNome'.");
    expect(one('var a:int = 1;\nvar b:int = "x";')).toBe("Main.sts:2:5 Type 'string' is not assignable to type 'number'.");
    expect(one("function f():void {\n    nada = 1;\n}")).toBe("Main.sts:2:5 Cannot find name 'nada'.");
    expect(one("var f:Function = function():void {\n  outro();\n};")).toBe("Main.sts:2:3 Cannot find name 'outro'.");
    expect(one("const N:int = 1;\nN = 2;")).toMatch(/^Main\.sts:2:1 Cannot assign to 'N'/);
    expect(one("extends Nada;\ntrace(1);")).toBe("Main.sts:1:9 Cannot find name 'Nada'.");
    expect(one("import stagescript.display.Sprite;\n  extends  Nada;")).toBe("Main.sts:2:12 Cannot find name 'Nada'.");
  });

  it("erro de sintaxe aponta o lugar", () => {
    expect(errors({ "Main.sts": "var a:int = 1;\ntrace(a));" })[0]).toMatch(/^Main\.sts:2:9 /);
  });

  it("var de dentro de um bloco não atravessa uma declaração solta", () => {
    expect(one("for (var i:int = 0; i < 2; i++) {}\nvar a:int;\ntrace(i);")).toBe(
      "Main.sts:3:7 Cannot find name 'i'. Declare `i` fora do bloco.",
    );
  });

  it("base que não é objeto de exibição", () => {
    expect(one("extends Event;\nimport stagescript.events.Event;\ntrace(1);")).toBe(
      "Main.sts:1:9 Event não é um objeto de exibição: o roteiro precisa estender Sprite, MovieClip, HtmlSprite...",
    );
    const solta = { "Coisa.sts": "package { public class Coisa {} }" };
    expect(one("extends Coisa;", solta)).toMatch(/^Main\.sts:1:9 Coisa não é um objeto de exibição/);
  });

  it("base componente React", () => {
    expect(one("extends Component;\nimport stagescript.react.Component;")).toBe(
      "Main.sts:1:9 Componentes React precisam de classe: envolva o arquivo em package { }.",
    );
  });

  it("nome já usado pela base", () => {
    expect(one("var width:int = 1;")).toBe('Main.sts:1:5 "width" já existe em Sprite: atribua sem "var" ou use outro nome.');
    expect(one("trace(1);\nvar name:String;")).toBe('Main.sts:2:5 "name" já existe em Sprite: atribua sem "var" ou use outro nome.');
    expect(one("function startDrag():void {}")).toBe(
      'Main.sts:1:10 "startDrag" já existe em Sprite: use "override function startDrag" ou outro nome.',
    );
    expect(errors({ "Main.sts": "override function toString():String { return 'm'; }\nwidth = 10;" })).toEqual([]);
  });

  it("nome de arquivo que não serve de classe, ou igual à base", () => {
    expect(errors({ "fase-1.sts": "trace(1);" }, "fase-1.sts")).toEqual([
      'fase-1.sts:1:1 "fase-1" não pode ser nome de classe: renomeie o arquivo (ex.: Fase1.sts).',
    ]);
    expect(errors({ "class.sts": "trace(1);" }, "class.sts")[0]).toContain('"class" não pode ser nome de classe');
    expect(errors({ "Sprite.sts": "trace(1);" }, "Sprite.sts")[0]).toContain("estenderia a si mesmo");
  });
});
