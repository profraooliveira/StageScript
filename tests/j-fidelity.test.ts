/** Fidelidade ao AS3: `.sts` compilado e executado contra o runtime e os tipos reais. */
import { afterEach, describe, expect, it, vi } from "vitest";
import * as runtime from "../src/index";
import { compileProject, type CompileOptions } from "../src/compiler";
import { typeFiles } from "./tipos";


function compile(sources: Record<string, string>, extra: Partial<CompileOptions> = {}) {
  return compileProject({ entry: "Main.sts", readFile: (p) => sources[p], typeFiles, format: "iife", ...extra });
}

function load(sources: Record<string, string>): any {
  const result = compile(sources);
  expect(result.diagnostics).toEqual([]);
  return new Function("StageScript", `return ${result.code}`)(runtime);
}

const file = (body: string, { header = "", imports = "", name = "Main", pack = "", extra = "" } = {}) => `package ${pack} {
  ${imports}
  public class ${name} ${header} {
${body}
  }
}
${extra}`;

afterEach(() => vi.useRealTimers());

describe("private por classe", () => {
  const Base = file(
    `private var v:int = 1;
    private var _x:int = 100;
    private static var count:int = 10;
    private function tag():String { return "base" + v; }
    public function base():Array {
      v++;
      return [v, this.v, _x, this["v"], tag(), count];
    }
    public function peek(other:Base):int { return other.v; }
    public function dynamicPeek(other:*):int { other.v += 5; return other.v; }`,
    { name: "Base" },
  );

  it("base e subclasse têm membros distintos, também contra privados do runtime", () => {
    const Main = load({
      "Base.sts": Base.replace("public class Base", "public class Base extends Sprite").replace("package  {", "package { import stagescript.display.Sprite;"),
      "Mid.sts": file(
        `private var v:int = 50;
    private var _x:int = 7;
    private var _stage:String = "meu";
    private var _listeners:int = 3;
    private static var count:int = 20;
    private function tag():String { return "mid" + this.v; }
    public function mid():Array {
      var other:Mid = new Mid();
      other.v = 9;
      v += 1;
      var self:Function = function():int { return v; };
      var t:Function = tag;
      return [v, other.v, _x, _stage, _listeners, t(), self(), count, { v: v }.v];
    }`,
        { name: "Mid", header: "extends Base" },
      ),
      "Main.sts": file(
        `public function test():Array {
      var m:Mid = new Mid();
      var clicks:int = 0;
      m.addEventListener("x", function(e:*):void { clicks++; });
      var mid:Array = m.mid();
      m.dispatchEvent(new Event("x"));
      var b:Base = new Base();
      return [mid, m.base(), m.peek(m), b.dynamicPeek(m), b.dynamicPeek(new Base()), clicks, m.stage];
    }`,
        { imports: "import stagescript.events.Event;" },
      ),
    });
    expect(new Main().test()).toEqual([
      [51, 9, 7, "meu", 3, "mid51", 51, 20, 51],
      [2, 2, 100, 2, "base2", 10],
      2,
      7,
      6,
      1,
      null,
    ]);
  });

  it("privado na base com público na subclasse, e diagnósticos com o nome original", () => {
    const sources = (body: string) => ({
      "Base.sts": file(`private var v:int = 1; public function get():int { return v; }`, { name: "Base" }),
      "Sub.sts": file(`public var v:int = 2;`, { name: "Sub", header: "extends Base" }),
      "Main.sts": file(`public function test():Array { var s:Sub = new Sub(); ${body} }`),
    });
    const Main = load(sources("return [s.v, s.get()];"));
    expect(new Main().test()).toEqual([2, 1]);

    const wrong = compile({
      "Base.sts": file(`private var v:int = 1;`, { name: "Base" }),
      "Sub.sts": file(`private var v:int = 2; public function bad():void { v = "x"; }`, { name: "Sub", header: "extends Base" }),
      "Main.sts": file(`public function test():void { var s:Sub = new Sub(); s.v = 3; }`),
    });
    expect(wrong.diagnostics.length).toBe(2);
    expect(wrong.diagnostics.map((d) => d.message).join("\n")).not.toContain("$p$");
    expect(wrong.diagnostics.map((d) => d.message).join("\n")).toContain("private");
  });
});

describe("erros do AS3", () => {
  it("throw/catch tipado, errorID, name, getStackTrace e nativos", () => {
    const Main = load({
      "Main.sts": file(
        `private function kind(n:int):String {
      try {
        if (n == 0) throw new ArgumentError("a", 2004);
        if (n == 1) throw new EOFError("fim");
        if (n == 2) throw new IllegalOperationError("op");
        if (n == 3) throw new RangeError("r", 1125);
        if (n == 4) throw new TypeError("t");
        if (n == 5) throw new SecurityError("s");
        throw new Error("e", 7);
      } catch (a:ArgumentError) {
        return [a.name, a.message, a.errorID].join();
      } catch (b:IOError) {
        return "io:" + b.name;
      } catch (c:IllegalOperationError) {
        return getQualifiedClassName(c);
      } catch (d:RangeError) {
        return [d.name, d.errorID, d.getStackTrace().length > 0].join();
      } catch (e:Error) {
        return [e.name, e.errorID, e is Error].join();
      }
      return "";
    }
    public function test():Array {
      var out:Array = [];
      for (var i:int = 0; i < 7; i++) out.push(kind(i));
      out.push(new VerifyError("v").toString(), new DefinitionError().name);
      return out;
    }`,
        { imports: "import stagescript.errors.*; import stagescript.utils.getQualifiedClassName;" },
      ),
    });
    expect(new Main().test()).toEqual([
      "ArgumentError,a,2004",
      "io:EOFError",
      "stagescript.errors::IllegalOperationError",
      "RangeError,1125,true",
      "TypeError,0,true",
      "SecurityError,0,true",
      "Error,7,true",
      "VerifyError: v",
      "DefinitionError",
    ]);
  });
});

describe("Array e Vector", () => {
  it("sort, sortOn, removeAt, insertAt, fixed, length e coerção int", () => {
    const Main = load({
      "Main.sts": file(
        `private var v:Vector.<int> = new Vector.<int>();
    public function test():Array {
      var a:Array = [10, 9, 1, 2];
      var nums:Array = a.concat(); nums.sort(Array.NUMERIC | Array.DESCENDING);
      var words:Array = ["b", "A", "c"]; words.sort(Array.CASEINSENSITIVE);
      var idx:Array = a.sort(Array.NUMERIC | Array.RETURNINDEXEDARRAY);
      var unique:* = [1, 1].sort(Array.UNIQUESORT);
      var fn:Array = [1, 3, 2]; fn.sort(function(x:int, y:int):int { return x - y; }, Array.DESCENDING);
      var people:Array = [{ n: "b", age: 30 }, { n: "a", age: 30 }, { n: "c", age: 4 }];
      people.sortOn(["age", "n"], [Array.NUMERIC, 0]);
      var names:Array = [];
      for each (var p:Object in people) names.push(p.n);
      var any:* = [3, 1, 2]; any.sort(Array.NUMERIC); any.insertAt(-1, 9);
      v.push(1.7, 2.2); v.unshift(0.5); v.insertAt(1, 5.9); v.splice(1, 0, 8.8);
      var removed:int = v.removeAt(-1);
      v.length = 6;
      var sum:int = 0;
      for each (var i:int in [1.5, 2.5]) sum += i;
      var k:int;
      for each (k in [3.9]) sum += k;
      var f:Vector.<Number> = new Vector.<Number>(2, true);
      var thrown:String = "";
      try { f.push(1); } catch (e:RangeError) { thrown += "push "; }
      try { f.length = 5; } catch (e:RangeError) { thrown += "length "; }
      try { f.removeAt(0); } catch (e:RangeError) { thrown += "removeAt"; }
      f[1] = 4;
      var was:Boolean = f.fixed;
      f.fixed = false;
      f.push(8);
      return [a, nums, words, idx, unique, fn, names, any, v, removed, sum, f, thrown, was, f.fixed];
    }`,
      ),
    });
    expect(new Main().test()).toEqual([
      [10, 9, 1, 2],
      [10, 9, 2, 1],
      ["A", "b", "c"],
      [2, 3, 1, 0],
      0,
      [3, 2, 1],
      ["c", "a", "b"],
      [1, 2, 9, 3],
      [0, 8, 5, 1, 0, 0],
      2,
      6,
      [0, 4, 8],
      "push length removeAt",
      true,
      false,
    ]);
  });
});

describe("stagescript.utils", () => {
  it("timers com argumentos extras e id numérico; nomes de classe", () => {
    vi.useFakeTimers();
    const Main = load({
      "Main.sts": file(
        `public var log:Array = [];
    public function start():Array {
      var once:uint = setTimeout(add, 10, "t", 1);
      var cancelled:uint = setTimeout(add, 10, "no", 0);
      clearTimeout(cancelled);
      var every:uint = setInterval(function(s:String):void { log.push(s); }, 20, "i");
      setTimeout(function():void { clearInterval(every); }, 50);
      var cls:Class = getDefinitionByName("Main") as Class;
      return [once > 0, cls == Main, getQualifiedClassName(this), getQualifiedSuperclassName(this) != null];
    }
    private function add(s:String, n:int):void { log.push(s + n); }`,
        {
          header: "extends Sprite",
          imports: `import stagescript.display.Sprite; import stagescript.utils.setTimeout; import stagescript.utils.setInterval;
  import stagescript.utils.clearTimeout; import stagescript.utils.clearInterval; import stagescript.utils.getDefinitionByName;
  import stagescript.utils.getQualifiedClassName; import stagescript.utils.getQualifiedSuperclassName;`,
        },
      ),
    });
    const main = new Main();
    expect(main.start()).toEqual([true, true, "Main", true]);
    vi.advanceTimersByTime(200);
    expect(main.log).toEqual(["t1", "i", "i"]);
  });
});

describe("is/as", () => {
  it("interfaces do runtime e tipos embutidos", () => {
    const Main = load({
      "Custom.sts": file(
        `public function addEventListener(type:String, listener:Function, useCapture:Boolean = false, priority:int = 0, weak:Boolean = false):void {}
    public function removeEventListener(type:String, listener:Function, useCapture:Boolean = false):void {}
    public function dispatchEvent(event:Event):Boolean { return true; }
    public function hasEventListener(type:String):Boolean { return false; }
    public function willTrigger(type:String):Boolean { return false; }`,
        { name: "Custom", header: "implements IEventDispatcher", imports: "import stagescript.events.Event; import stagescript.events.IEventDispatcher;" },
      ),
      "Main.sts": file(
        `public function test():Array {
      var s:Object = new Sprite();
      var d:IEventDispatcher = s as IEventDispatcher;
      var values:Array = [Sprite, this.test, [1], "s", 1.5, 3, -1, true, {}];
      var out:Array = [s is IEventDispatcher, d != null, new Custom() is IEventDispatcher, ({}) is IEventDispatcher];
      for each (var x:* in values) {
        out.push([x is Class, x is Function, x is Object, x is Array, x is String, x is Number, x is int, x is uint, x is Boolean].map(Number).join(""));
      }
      out.push(IEventDispatcher is Class, (Sprite as Class) != null, ("a" as String), (1.5 as int));
      return out;
    }`,
        { imports: "import stagescript.display.Sprite; import stagescript.events.IEventDispatcher;" },
      ),
    });
    expect(new Main().test()).toEqual([
      true, true, true, false,
      "111000000",
      "011000000",
      "001100000",
      "001010000",
      "001001000",
      "001001110",
      "001001100",
      "001000001",
      "001000000",
      true, true, "a", null,
    ]);
  });
});

describe("nomes qualificados", () => {
  it("inline e duas classes de mesmo nome simples", () => {
    const item = (pack: string) => file(`public static const KIND:String = "${pack}"; public function kind():String { return KIND; }`, { name: "Item", pack });
    const Main = load({
      "a/Item.sts": item("a"),
      "b/Item.sts": item("b"),
      "Main.sts": file(
        `private var other:b.Item;
    public function test():Array {
      var s:stagescript.display.Sprite = new stagescript.display.Sprite();
      var first:Item = new Item();
      other = new b.Item();
      var list:Vector.<b.Item> = new Vector.<b.Item>();
      list.push(other);
      var o:Object = other;
      return [s is stagescript.display.Sprite, first.kind(), other.kind(), a.Item.KIND, b.Item.KIND, o is Item, o is b.Item, list.length];
    }`,
        { imports: "import a.Item; import b.Item;" },
      ),
    });
    expect(new Main().test()).toEqual([true, "a", "b", "a", "b", false, true, 1]);
    const wrong = compile({ "Main.sts": file(`public function test():void { var s:stagescript.display.Sprite = new stagescript.display.Sprite(); s.x = "a"; }`) });
    expect(wrong.diagnostics[0]).toMatchObject({ line: 4 });
    expect(wrong.diagnostics[0]!.message).not.toContain("$q$");
  });
});

describe("acesso dinâmico (* e Object)", () => {
  it("Dictionary preserva a chave-objeto e métodos saem vinculados", () => {
    const Main = load({
      "Main.sts": file(
        `private var count:int = 0;
    public function inc():int { return ++count; }
    public function test():Array {
      var d:Object = new Dictionary();
      var w:* = new Dictionary();
      var a:Object = {}, b:Object = {};
      d[a] = 1; d[b] = 2; w[a] = "a"; w[b] = "b";
      var plain:Object = { x: 1 }, list:* = [5, 6], i:* = 1;
      var self:* = this;
      var f:Function = self.inc;
      var raw:Function = function():int { return 0; };
      var cfg:Object = { handler: raw };
      f(); f();
      return [d[a], d[b], w[a], a in d, plain["x"], list[i], count, cfg.handler == raw, self.inc == inc];
    }`,
        { imports: "import stagescript.utils.Dictionary;" },
      ),
    });
    expect(new Main().test()).toEqual([1, 2, "a", true, 1, 6, 2, true, true]);
  });
});

describe("bloco static e labels", () => {
  it("inicializa a classe e sai de laços rotulados", () => {
    const Main = load({
      "Main.sts": file(
        `private static var table:Array = [];
    public static var total:int;
    {
      for (var i:int = 0; i < 3; i++) table.push(i * 2);
      total = table.length;
    }
    public function test():Array {
      var seen:Array = [];
      outer: for (var i:int = 0; i < 3; i++) {
        for each (var v:int in table) {
          if (v == 4) continue outer;
          if (i == 2) break outer;
          seen.push(i + ":" + v);
        }
      }
      return [table, total, seen];
    }`,
      ),
    });
    expect(new Main().test()).toEqual([[0, 2, 4], 3, ["0:0", "0:2", "1:0", "1:2"]]);
  });
});
