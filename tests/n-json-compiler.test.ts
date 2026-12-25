/** Metadados e tabelas de campos geradas pelo compilador (inclusive com `async`). */
import { describe, expect, it } from "vitest";
import { compileProject, type CompileOptions } from "../src/compiler";
import * as runtime from "../src/index";
import { typeFiles } from "./tipos";


function compile(sources: Record<string, string>, extra: Partial<CompileOptions> = {}) {
  return compileProject({ entry: "Main.sts", readFile: (p) => sources[p], typeFiles, format: "iife", ...extra });
}

/** Compila, executa com o runtime de verdade e devolve a instância de Main. */
function run(sources: Record<string, string>) {
  const result = compile(sources);
  expect(result.diagnostics).toEqual([]);
  const Main = new Function("StageScript", `return ${result.code}`)(runtime);
  return { main: new Main(), code: result.code };
}

const main = (body: string, imports = "") => `package {
  import stagescript.net.Json;
  ${imports}
  public class Main {
    ${body}
  }
}`;

const errors = (sources: Record<string, string>) =>
  compile(sources).diagnostics.map((d) => `${d.file}:${d.line}: ${d.message}`);

const tablesOf = (code: string): string[] => [...code.matchAll(/__json\((\w+),/g)].map((m) => m[1]!).sort();

describe("metadados", () => {
  it("name, required e Transient, nos dois sentidos", () => {
    const { main: m, code } = run({
      "Main.sts": main(`public function test():Array {
        var p:Pessoa = Json.decode('{"created_at":"2024-01-02T00:00:00Z","nome":"a","temp":9,"oculto":1}', Pessoa);
        return [p.criado.getUTCFullYear(), p.temp, p.a, p.b, Json.encode(p)];
      }`),
      "Pessoa.sts": `package {
        public class Pessoa {
          [Json(name="created_at", required)] public var criado:Date;
          public var nome:String;
          [Transient] public var temp:int = 3;
          [Transient] public var a:int, b:int;
        }
      }`,
    });
    const [year, temp, a, b, text] = m.test();
    expect([year, temp, a, b]).toEqual([2024, 3, 0, 0]);
    expect(JSON.parse(text)).toEqual({ created_at: "2024-01-02T00:00:00.000Z", nome: "a" });
    expect(code).not.toContain("@sts");
  });

  it("[Json] na mesma linha da classe gera JavaScript válido e força a tabela", () => {
    const sources = {
      "Main.sts": main(`public var d:Dto;`),
      "Dto.sts": `package { [Json] public class Dto { public var x:int; } }`,
    };
    const { code } = run(sources);
    expect(tablesOf(code)).toEqual(["Dto"]);
    const esm = compile(sources, { format: "esm", declarations: true });
    expect(esm.code + esm.dts).not.toContain("@sts");
  });

  it("nome com `*/` e aspas simples", () => {
    const { main: m } = run({
      "Main.sts": main(`public function test():String { var d:Dto = Json.decode({ "a*/b": "ok" }, Dto); return d.x; }`),
      "Dto.sts": `package { public class Dto { [Json(name='a*/b')] public var x:String; } }`,
    });
    expect(m.test()).toBe("ok");
  });

  it("erros de compilação com a linha do .sts", () => {
    const list = errors({
      "Main.sts": main(`public var d:Dto;`),
      "Dto.sts": `package {
  [Json] public class Dto {
    [Json(nome="x")] public var a:int;
    [Json(name="z")] public var b:int, c:int;
  }
}`,
    });
    expect(list[0]).toContain('Dto.sts:3: [Json]: chave desconhecida ou mal escrita "nome"');
    expect(list[1]).toContain("Dto.sts:4: [Json(name)] não vale numa declaração com vários campos");
    expect(
      errors({
        "Main.sts": main(`public var d:Dto;`),
        "Dto.sts": `package {
  public class Dto {
    [Json] public function f():void {}
    [Json(name="k")] public var a:int;
    public var k:int;
  }
}`,
      }),
    ).toEqual(["Dto.sts:3: [Json] e [Transient] só valem para campos, get/set e classes."]);
    expect(
      errors({
        "Main.sts": main(`public function t():void { Json.decode("{}", Dto); }`),
        "Dto.sts": `package {
  public class Dto {
    [Json(name="k")] public var a:int;
    public var k:int;
  }
}`,
      }),
    ).toEqual(['Dto.sts:4: Dto: dois campos com o nome "k" no JSON.']);
  });

  it("construtor com parâmetro obrigatório é erro só quando há decode", () => {
    const dto = `package {
  public class Usuario {
    public var id:int;
    public function Usuario(id:int) { this.id = id; }
  }
}`;
    expect(errors({ "Main.sts": main(`public function t():void { Json.decode("{}", Usuario); }`), "Usuario.sts": dto })).toEqual([
      "Usuario.sts:4: Usuario: o construtor precisa funcionar sem argumentos para ser usado com Json.decode",
    ]);
    expect(errors({ "Main.sts": main(`public function t():String { return Json.encode(new Usuario(1)); }`), "Usuario.sts": dto })).toEqual([]);
  });
});

describe("quem recebe tabela", () => {
  const model = {
    "Animal.sts": `package { public class Animal { public var nome:String; } }`,
    "Cao.sts": `package { public class Cao extends Animal { public var raca:String; public var dono:Dono; } }`,
    "Dono.sts": `package { public class Dono { public var pets:Vector.<Animal>; } }`,
    "Solta.sts": `package { public class Solta { public var x:int; } }`,
  };

  it("projeto sem uso não contém __json", () => {
    const { code } = run({ ...model, "Main.sts": main(`public var c:Cao; public var s:Solta = new Solta();`) });
    expect(code).not.toContain("__json");
  });

  it("decode: a classe, os campos, as super e subclasses; o resto fica de fora", () => {
    const { main: m, code } = run({
      ...model,
      "Main.sts": main(`public var s:Solta = new Solta();
        public function test():Cao { return Json.decode({ nome: "rex", dono: { pets: [{ nome: "b" }] } }, Cao); }`),
    });
    expect(tablesOf(code)).toEqual(["Animal", "Cao", "Dono"]);
    const dog = m.test();
    expect([dog.nome, dog.dono.pets[0].nome]).toEqual(["rex", "b"]);
  });

  it("encode: subclasses entram e literais são percorridos", () => {
    const { main: m, code } = run({
      ...model,
      "Main.sts": main(`public var c:Cao = new Cao();
        public function test():String {
          var a:Animal = c;
          c.nome = "rex";
          return Json.encode({ lista: [a, new Dono()], n: 1 });
        }`),
    });
    expect(tablesOf(code)).toEqual(["Animal", "Cao", "Dono"]);
    expect(JSON.parse(m.test())).toEqual({ lista: [{ nome: "rex", raca: null, dono: null }, { pets: null }], n: 1 });
  });

  it("argumento sem tipo conhecido dá tabela a todas as classes que não herdam do runtime", () => {
    for (const body of [
      `public function t(c:Class):* { return Json.decode("{}", c); }`,
      `public function t(v:*):String { return Json.encode(v); }`,
      `public function t(v:Object):String { return Json.encode([v]); }`,
    ]) {
      const { code } = run({
        ...model,
        "Main.sts": main(`public var s:Solta; public function u():void { var x:Visual; } ${body}`),
        "Visual.sts": `package { import stagescript.display.Sprite; public class Visual extends Sprite { public var zz:int; } }`,
      });
      // a própria Main não herda de nada
      expect(tablesOf(code)).toEqual(["Main", "Solta"]);
    }
  });

  it("ciclo de import, classe secundária, privado renomeado e tipos do runtime", () => {
    const { main: m, code } = run({
      "Main.sts": main(`public function test():Array {
        var a:A = Json.decode({ b: { a: { n: 1 } }, extra: { v: 2 }, v: 5, quando: 0 }, A);
        return [a.b.a.n, a.extra.v, a.lerV(), Json.encode(a)];
      }`),
      "A.sts": `package {
        public class A extends Base {
          public var b:B;
          public var extra:Extra;
          public var quando:Date;
          public var n:int;
          [Json] private var v:int;
          public function lerV():int { return v; }
        }
      }
      class Extra { public var v:int; }`,
      "B.sts": `package { public class B { public var a:A; } }`,
      "Base.sts": `package { public class Base { private var v:int = 7; public function base():int { return v; } } }`,
    });
    expect(code).toContain("v$p$");
    const [n, extra, v, text] = m.test();
    expect([n, extra, v]).toEqual([1, 2, 5]);
    expect(JSON.parse(text)).toMatchObject({ v: 5, quando: "1970-01-01T00:00:00.000Z", extra: { v: 2 } });
  });

  it("get/set marcados entram; só get entra apenas no encode; dynamic", () => {
    const { main: m, code } = run({
      "Main.sts": main(`public function test():Array {
        var d:Dto = Json.decode({ par: 2, lido: 9, livre: true }, Dto);
        return [d.par, d.lido, d.livre, Json.encode(d)];
      }`),
      "Dto.sts": `package {
        public dynamic class Dto {
          private var _par:int;
          [Json] public function get par():int { return _par; }
          public function set par(v:int):void { _par = v; }
          [Json] public function get lido():int { return 1; }
        }
      }`,
    });
    const [par, lido, livre, text] = m.test();
    expect([par, lido, livre]).toEqual([2, 1, true]);
    expect(JSON.parse(text)).toEqual({ par: 2, lido: 1, livre: true });
    expect(code).toMatch(/\], 1\)/);
  });
});

describe("async function f():Tipo", () => {
  it("método, função, anônima e arrow viram Promise, com coerção int", async () => {
    const { main: m } = run({
      "Main.sts": main(`
        public async function inteiro():int { return 1.5; }
        public async function nada():void { await inteiro(); }
        public async function anotada():Promise<String> { return "a"; }
        public function outras():Array {
          var f:Function = async function():Number { return 2; };
          async function g():String { return "g"; }
          var h:Function = async (v:int):int => v;
          return [f(), g(), h(3)];
        }`),
    });
    expect(await m.inteiro()).toBe(1);
    expect(await m.nada()).toBeUndefined();
    expect(await m.anotada()).toBe("a");
    expect(await Promise.all(m.outras())).toEqual([2, "g", 3]);
  });
});
