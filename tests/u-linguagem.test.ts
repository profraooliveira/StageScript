/** Semântica da linguagem nas bordas, observada ao executar o JavaScript gerado. */
import { describe, expect, it } from "vitest";
import { main, run } from "./f-support";

const SLOW = { timeout: 60_000 };

/** Compila `Main` com os membros dados e devolve o valor de `teste()`. */
const avalia = (membros: string, extra = "") => {
  const { main: m } = run({ "Main.sts": main(`public function teste():Array {\n${membros}\n}`, extra) });
  return m.teste() as unknown[];
};

describe("int e uint", SLOW, () => {
  it("dão a volta nos limites de 32 bits", () => {
    expect(
      avalia(`
        var i:int = 2147483647; i++;
        var u:uint = 0; u--;
        var j:int = -2147483648; j--;
        return [i, u, j];`),
    ).toEqual([-2147483648, 4294967295, 2147483647]);
  });

  it("truncam em direção a zero e tratam NaN e Infinity como 0, também em +=", () => {
    expect(
      avalia(`
        var a:int = -1.9;
        var b:uint = -1.9;
        var c:int = 0 / 0;
        var d:int = 1 / 0;
        var e:int = 5; e += 0.9; 
        var f:int = 7; f /= 2;
        return [a, b, c, d, e, f, int("12.7"), uint(-1), int(null)];`),
    ).toEqual([-1, 4294967295, 0, 0, 5, 3, 12, 4294967295, 0]);
  });
});

describe("is, as e casts", SLOW, () => {
  it("null não é instância de nada; int e uint olham o valor, não a declaração", () => {
    expect(
      avalia(`
        var n:* = null;
        var x:Number = 3;
        return [n is Object, n as String, x is int, 3.5 is int, -1 is uint, "a" is Number, 3 as String, String(3)];`),
    ).toEqual([false, null, true, false, false, false, null, "3"]);
  });

  it("interface vale para subclasses e para interfaces herdadas", () => {
    expect(
      avalia(
        `var f:Object = new Filha();
         return [f is IVoa, f is IMove, (f as IMove) == f, this as IVoa];`,
        `interface IMove { }
         interface IVoa extends IMove { }
         class Base implements IVoa { }
         class Filha extends Base { }`,
      ),
    ).toEqual([true, true, true, null]);
  });

  it("cast para o tipo errado lança TypeError", () => {
    expect(
      avalia(
        `var o:Object = new Outra();
         try { var a:Uma = Uma(o); } catch (e:TypeError) { return ["TypeError"]; }
         return ["passou"];`,
        `class Uma { } class Outra { }`,
      ),
    ).toEqual(["TypeError"]);
  });
});

describe("métodos vinculados e this", SLOW, () => {
  it("o método guardado em variável mantém o this e é sempre a mesma função", () => {
    expect(
      avalia(
        `var c:Contador = new Contador();
         var f:Function = c.soma;
         f(); f();
         return [c.total, f == c.soma, c.soma == new Contador().soma];`,
        `class Contador { public var total:int; public function soma():void { total++; } }`,
      ),
    ).toEqual([2, true, false]);
  });

  it("parâmetro e variável local escondem o membro só dentro da função", () => {
    expect(
      avalia(`
        x = 1;
        var f:Function = function(x:int):Array { return [x]; };
        var g:Function = function():int { var x:int = 9; return x; };
        return [f(5), g(), x];`),
    ).toEqual([[5], 9, 1]);
  });
});

describe("private por classe", SLOW, () => {
  it("cada classe enxerga o próprio membro privado de mesmo nome", () => {
    expect(
      avalia(
        `var f:Filha = new Filha();
         return [f.doPai(), f.daFilha()];`,
        `class Pai { private var v:String = "pai"; public function doPai():String { return v; } }
         class Filha extends Pai { private var v:String = "filha"; public function daFilha():String { return v; } }`,
      ),
    ).toEqual(["pai", "filha"]);
  });
});

describe("for each, for in e valores padrão", SLOW, () => {
  it("for each sobre null não entra; sobre objeto percorre os valores, com break e continue", () => {
    expect(
      avalia(`
        var vistos:Array = [];
        var nada:Array = null;
        for each (var n:* in nada) vistos.push("nunca");
        for (var k:String in nada) vistos.push("nunca");
        for each (var v:int in {a: 1.5, b: 2, c: 3, d: 4}) {
          if (v == 2) continue;
          if (v == 4) break;
          vistos.push(v);
        }
        return vistos;`),
    ).toEqual([1, 3]);
  });

  it("locais e campos sem inicializador têm o padrão do tipo", () => {
    expect(
      avalia(
        `var i:int; var u:uint; var n:Number; var b:Boolean; var s:String; var o:Object; var q:*;
         var c:Campos = new Campos();
         return [i, u, n, b, s, o, q, c.i, c.n, c.b, c.s];`,
        `class Campos { public var i:int; public var n:Number; public var b:Boolean; public var s:String; }`,
      ),
    ).toEqual([0, 0, NaN, false, null, null, undefined, 0, NaN, false, null]);
  });

  it("Vector nasce com o padrão do tipo e o fixo recusa crescer", () => {
    expect(
      avalia(`
        var a:Vector.<int> = new Vector.<int>(3);
        var f:Vector.<String> = new Vector.<String>(2, true);
        var recusou:Boolean = false;
        try { f.push("x"); } catch (e:RangeError) { recusou = true; }
        return [a[0], a.length, f[0], recusou, f.length];`),
    ).toEqual([0, 3, null, true, 2]);
  });
});
