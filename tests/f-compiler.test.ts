import { describe, expect, it } from "vitest";
import { compileProject, parseImports } from "../src/compiler";
import { compile, fakeRuntime, main, run, typeFiles } from "./f-support";

const evaluate = (body: string, extra = "") => run({ "Main.sts": main(body, extra) }).main.test();

describe("this implícito e métodos", () => {
  it("membro próprio, herdado de classe .sts e herdado do runtime", () => {
    const { main: m, log } = run({
      "Base.sts": `package {
        import stagescript.display.MovieClip;
        public class Base extends MovieClip {
          protected var speed:Number = 4;
          protected function bump():void { x += speed; }
        }
      }`,
      "Main.sts": `package {
        public class Main extends Base {
          private var own:int = 1;
          public function Main() {
            bump();
            y = own + speed;
            stop();
            name = "hero";
            trace(parent == null, name, currentFrame);
          }
        }
      }`,
    });
    expect([m.x, m.y, m.playing, m.name]).toEqual([4, 5, false, "hero"]);
    expect(log).toEqual(["true hero 1"]);
  });

  it("método vinculado funciona em add/removeEventListener", () => {
    const { main: m, Main } = run({
      "Main.sts": main(`
        public var count:int = 0;
        public function Main() {
          addEventListener(Event.ENTER_FRAME, onFrame);
        }
        private function onFrame(e:Event):void { count++; }
        public function off():void { removeEventListener(Event.ENTER_FRAME, this.onFrame); }
        public function same():Boolean { var f:Function = onFrame; return f == this.onFrame; }
      `),
    });
    const tick = () => m.dispatchEvent({ type: "enterFrame" });
    tick();
    tick();
    expect(m.count).toBe(2);
    expect(m.same()).toBe(true);
    m.off();
    tick();
    expect(m.count).toBe(2);
    expect(new Main().listeners.enterFrame).toHaveLength(1);
  });

  it("funções aninhadas e anônimas capturam o this; super.m() e método como valor de super", () => {
    const out = run({
      "Base.sts": `package { public class Base { protected var n:int = 10;
        public function who():String { return "base " + n; } } }`,
      "Main.sts": `package {
        public class Main extends Base {
          override public function who():String { return "main+" + super.who(); }
          public function test():Array {
            var total:int = 0;
            var add:Function = function(v:int):void { total += v + n; };
            function twice():void { add(1); add(2); }
            twice();
            var parentWho:Function = super.who;
            var mine:Function = who;
            return [total, parentWho(), mine()];
          }
        }
      }`,
    }).main.test();
    expect(out).toEqual([23, "base 10", "main+base 10"]);
  });

  it("static, const e membros estáticos sem qualificar", () => {
    expect(
      evaluate(`
        public static const STEP:int = 3;
        private static var total:int;
        private static function inc():void { total += STEP; }
        public function test():Array { inc(); inc(); return [total, Main.STEP]; }
      `),
    ).toEqual([6, 3]);
  });
});

describe("tipos", () => {
  it("int e uint coagem em declaração, atribuição, parâmetro, retorno e ++/--", () => {
    expect(
      evaluate(`
        private var f:int = 2;
        private function half(v:int):int { return v / 2; }
        public function test():Array {
          var i:int = 7/2;
          var u:uint = -1;
          var j:int = 0; j = 9.9; j += 0.7;
          f += 1.9;
          var z:uint = 0; z--;
          var k:int = 2147483647; var old:int = k++;
          var v:Vector.<int> = new Vector.<int>(2); v[0] = 5.5; var p:int = 0; v[p++] += 2.5;
          return [i, u, j, half(7.9), f, z, old, k, v[0], v[1], p, int("12.7"), uint(-2), Number("3"), String(5), Boolean("")];
        }
      `),
    ).toEqual([3, 4294967295, 9, 3, 3, 4294967295, 2147483647, -2147483648, 7, 0, 1, 12, 4294967294, 3, "5", false]);
  });

  it("valores padrão por tipo", () => {
    expect(
      evaluate(`
        private var a:int; private var b:Number; private var c:Boolean; private var d:Sprite; private var e:String;
        public function test():Array {
          var i:int; var n:Number; var flag:Boolean; var o:Object, s:Sprite;
          var seen:Array = [];
          for (var k:int = 0; k < 2; k++) { var acc:int; acc += 1; seen.push(acc); }
          return [a, b, c, d, e, i, n, flag, o, s, seen];
        }
      `),
    ).toEqual([0, NaN, false, null, null, 0, NaN, false, null, null, [1, 2]]);
  });

  it("is, as e casts com classes e interfaces", () => {
    const { main: m } = run({
      "IRun.sts": `package { public interface IRun { function run():String; } }`,
      "IFly.sts": `package { public interface IFly extends IRun { function get wings():int; } }`,
      "Bird.sts": `package { public class Bird implements IFly {
        public function run():String { return "run"; } public function get wings():int { return 2; } } }`,
      "Main.sts": main(`
        public function test():Array {
          var b:Object = new Bird();
          var r:IRun = b as IRun;
          var f:Function = r.run;
          var bad:Sprite = b as Sprite;
          var failed:Boolean = false;
          try { Sprite(b); } catch (e:TypeError) { failed = true; }
          var num:* = 5;
          return [b is Bird, b is IRun, b is IFly, b is Sprite, this is Sprite, this is IRun,
            num is int, num is Number, num is String, "a" is String, null is Object,
            r != null, bad, IFly(b).wings, Bird(b).run(), f(), failed, (num as String)];
        }
      `),
    });
    expect(m.test()).toEqual([true, true, true, false, true, false, true, true, false, true, false, true, null, 2, "run", "run", true, null]);
  });

  it("Vector, literais, for each e for in", () => {
    expect(
      evaluate(`
        public function test():Array {
          var v:Vector.<Number> = new <Number>[1, 2, 3];
          var nested:Vector.<Vector.<int>> = new Vector.<Vector.<int>>();
          nested.push(new <int>[4]);
          var sum:Number = 0;
          for each (var n:Number in v) sum += n;
          var obj:Object = { a: 1, b: 2 };
          var keys:Array = [];
          for (var k:String in obj) keys.push(k);
          var idx:int = 0;
          for (var i:int in [5, 6]) idx += i + 10;
          var last:int;
          for each (last in nested[0]) {}
          for each (var none:* in null) {}
          var re:RegExp = /a{2}\\/"/g;
          return [sum, keys.join(), idx, last, v.length, re.test('aa/"'), new Vector.<int>().length];
        }
      `),
    ).toEqual([6, "a,b", 21, 4, 3, true, 0]);
  });

  it("Dictionary preserva chaves de objeto", () => {
    expect(
      evaluate(`
        public function test():Array {
          var d:Dictionary = new Dictionary();
          var a:Object = {}, b:Object = {};
          d[a] = 1; d[b] = 2; d["s"] = 3;
          var total:int = 0;
          for each (var v:int in d) total += v;
          var objects:int = 0;
          for (var k:Object in d) if (k === a || k === b) objects++;
          delete d[b];
          return [d[a], d[b], total, objects, a in d, b in d];
        }
      `),
    ).toEqual([1, undefined, 6, 2, true, false]);
  });
});

describe("classes e funções", () => {
  it("getter/setter, parâmetro padrão, rest, super e switch", () => {
    const { main: m, log } = run({
      "Base.sts": `package { public class Base {
        private var _hp:int;
        public function Base(hp:int = 5) { _hp = hp; }
        public function get hp():int { return _hp; }
        public function set hp(v:int):void { _hp = v < 0 ? 0 : v; }
      } }`,
      "Main.sts": `package {
        public final class Main extends Base {
          public var log:Array = [], count:int = 2;
          public function Main():void { super(); trace("hp", hp); hp -= 100; trace(hp); hp = 3.8; trace(hp); }
          private function join(sep:String = "-", ...rest):String { return rest.join(sep); }
          public function test():Array {
            var r:String = "";
            switch (hp) { case 3: r = "three"; break; default: r = "other"; }
            return [join(), join("+", 1, 2), r, log.length, count, getTimer() ];
          }
        }
      }`,
    });
    expect(log).toEqual(["hp 5", "0", "3"]);
    expect(m.test()).toEqual(["", "1+2", "three", 0, 2, 42]);
  });

  it("construtor implícito chama super, metadados e múltiplos catch", () => {
    const { main: m } = run({
      "Main.sts": `package {
        import stagescript.display.*;
        [SWF(width="800", height="600")]
        public class Main extends Sprite {
          public var made:Boolean;
          public function Main() { made = true; addChild(new Sprite()); }
          private function thrower(n:int):void { if (n == 0) throw new RangeError("r"); if (n == 1) throw new Error("e"); throw "s"; }
          public function test():Array {
            var out:Array = [];
            for (var i:int = 0; i < 3; i++) {
              try {
                try { thrower(i); }
                catch (r:RangeError) { out.push("range " + r.message); }
                catch (e:Error) { out.push("error " + e.message); }
                finally { out.push("f"); }
              } catch (x:*) { out.push("any " + x); }
            }
            return out;
          }
        }
      }`,
    });
    expect([m.made, m.children.length]).toEqual([true, 1]);
    expect(m.test()).toEqual(["range r", "f", "error e", "f", "f", "any s"]);
  });

  it("projeto com 3 pacotes e import circular", () => {
    const sources = {
      "game/Main.sts": `package game {
        import game.actors.Hero;
        public class Main { public var hero:Hero; public static const TITLE:String = "t";
          public function Main() { hero = new Hero(this); }
          public function test():Array { return [hero.title(), hero.weapon.owner == hero, Hero.count]; }
        }
      }`,
      "game/actors/Hero.sts": `package game.actors {
        import game.Main;
        import game.items.*;
        public class Hero extends Actor { public static var count:int = Actor.BASE + 1; private var main:Main; public var weapon:Sword;
          public function Hero(main:Main) { this.main = main; weapon = new Sword(this); }
          public function title():String { return Main.TITLE + main.hero.weapon.dmg; }
        }
      }`,
      "game/actors/Actor.sts": `package game.actors { public class Actor { public static const BASE:int = 1;
        public function spawn():Hero { return new Hero(null); } } }`,
      "game/items/Sword.sts": `package game.items {
        import game.actors.Hero;
        public class Sword { public var owner:Hero; public var dmg:int = 9;
          public function Sword(o:Hero) { owner = o; } }
      }`,
    };
    const { main: m, result } = run(sources, "game/Main.sts");
    expect(m.test()).toEqual(["t9", true, 2]);
    expect(result.files.sort()).toEqual(Object.keys(sources).sort());
  });
});

describe("registro por nome, stagescript.html.* e campos declarados", () => {
  it("registra classes e interfaces pelo nome qualificado", () => {
    const { runtime, Main } = run(
      {
        "game/Main.sts": `package game { public class Main implements IThing { public function test():Object { return new Hero(); } } }`,
        "game/Hero.sts": `package game { public class Hero {} }`,
        "game/IThing.sts": `package game { public interface IThing {} }`,
      },
      "game/Main.sts",
    );
    expect(runtime.__getDefinitionByName("game.Main")).toBe(Main);
    expect(runtime.__getDefinitionByName("game::Hero")).toBeTypeOf("function");
    expect(runtime.__getDefinitionByName("game.IThing")).not.toBeNull();
    expect(runtime.__getDefinitionByName("Nope")).toBeNull();
  });

  it("classe sem pacote registra o nome simples", () => {
    const { runtime, Main } = run({ "Main.sts": `package { public class Main {} }` });
    expect(runtime.__getDefinitionByName("Main")).toBe(Main);
  });

  it("import stagescript.html.* resolve para o runtime", () => {
    const { main: m } = run({
      "Main.sts": `package {
        import stagescript.html.HtmlSprite;
        public class Main extends HtmlSprite {
          public function test():String { addClass("on"); return className; }
        }
      }`,
    });
    expect(m.test()).toBe("on");
  });

  it("campos sem inicializador são próprios antes do construtor e o valor da base sobrevive", () => {
    const { main: m } = run({
      "Base.sts": `package { public class Base {
        public function Base() { this["bound"] = "from base"; this["preset"] = 3; } } }`,
      "Main.sts": `package {
        public class Main extends Base {
          public var bound:Object;
          public var preset:int = 1;
          public var empty:Object;
          public var list:Array = [];
          public var untyped:*;
          public var seen:Array;
          public function Main() {
            seen = [hasOwnProperty("empty"), empty, hasOwnProperty("bound"), hasOwnProperty("untyped")];
          }
        }
      }`,
    });
    expect([m.bound, m.preset, m.empty, m.list]).toEqual(["from base", 3, null, []]);
    expect(m.seen).toEqual([true, null, true, true]);
  });
});

describe("saída e diagnósticos", () => {
  it("esm importa do runtime e exporta a document class", () => {
    const result = compile({ "Main.sts": main(`public function Main() { trace(Event.ENTER_FRAME); }`) }, "Main.sts", "esm");
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toMatch(/^import \{ [^}]*Sprite[^}]* \} from "stagescript";/);
    expect(result.code).toContain('export default __m["Main"];');
  });

  it("erro de tipo aponta arquivo, linha e coluna do .sts", () => {
    const { diagnostics } = compile({ "Main.sts": main(`    public function test():void {\n      var s:String = 1; x = "a";\n    }`) });
    expect(diagnostics.map((d) => [d.file, d.line, d.column])).toEqual([
      ["Main.sts", 7, 11],
      ["Main.sts", 7, 25],
    ]);
  });

  it("símbolo não resolvido, membro inexistente e import ausente", () => {
    const unknown = compile({ "Main.sts": main(`public function test():void {\n  missing();\n  this.nope = 1;\n}`) });
    expect(unknown.diagnostics.map((d) => d.line)).toEqual([7, 8]);
    const noImport = compile({ "Main.sts": `package {\n  import a.B;\n  public class Main {}\n}` });
    expect(noImport.diagnostics[0]).toMatchObject({ file: "Main.sts", line: 2, column: 3 });
  });

  it("erro de sintaxe aponta a linha", () => {
    const { diagnostics, code } = compile({
      "Main.sts": `package {\n  public class Main {\n    public function f():void {\n      var a:int = ;\n    }\n  }\n}`,
    });
    expect(code).toBe("");
    expect(diagnostics[0]).toMatchObject({ file: "Main.sts", line: 4, severity: "error" });
  });

  it("typeCheck: false só traduz", () => {
    const source = main(`public function Main() { var s:String = 1; x = 2; }`);
    const result = compileProject({ entry: "Main.sts", readFile: (p) => (p === "Main.sts" ? source : undefined), typeFiles, format: "iife", typeCheck: false });
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain("this.x = 2");
  });

  it("parseImports", () => {
    expect(parseImports(`package { import stagescript.display.Sprite; import game.*; // import x.Y\n }`)).toEqual([
      "stagescript.display.Sprite",
      "game.*",
    ]);
  });

  it("runtime falso reexporta todos os helpers", () => {
    expect(Object.keys(fakeRuntime().runtime)).toContain("__field");
  });
});
