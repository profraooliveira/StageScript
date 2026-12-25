import { describe, expect, it } from "vitest";
import ts from "typescript";
import { compile, fakeRuntime, typeFiles } from "./f-support";

const fakeTypes: Record<string, string> = {
  "node_modules/fakelib/package.json": JSON.stringify({ name: "fakelib", types: "index.d.ts" }),
  "node_modules/fakelib/index.d.ts": `
    export class Mesh { position: { x: number }; name: string; constructor(name?: string); move(dx: number): void; }
    export function sum(a: number, b: number): number;
    export function later<T>(value: T): Promise<T>;
    export interface Options { fast?: boolean }
    declare const version: string;
    export default version;
  `,
};
const resolveTypeFile = (path: string) => fakeTypes[path];

const fakelib = (() => {
  class Mesh {
    position = { x: 0 };
    constructor(public name = "mesh") {}
    move(dx: number) {
      this.position.x += dx;
    }
  }
  return { Mesh, sum: (a: number, b: number) => a + b, later: async <T>(v: T) => v, default: "1.2.3" };
})();

const options = { resolveTypeFile, globals: { fakelib: "FAKE" }, packages: { fake: "fakelib" } };

function execute(sources: Record<string, string>, extra = {}) {
  const result = compile(sources, "Main.sts", "iife", { ...options, ...extra });
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  const { runtime } = fakeRuntime();
  const Main = new Function("StageScript", "FAKE", `return ${result.code}`)(runtime, fakelib);
  return { main: new Main(), result };
}

describe("bibliotecas externas", () => {
  it("imports no estilo AS3 pelo mapa packages", () => {
    const { main } = execute({
      "Main.sts": `package {
        import fake.Mesh;
        import fake.sum;
        public class Main { public function test():Array {
          var m:Mesh = new Mesh("a"); m.move(sum(1, 2));
          return [m.name, m.position.x, m is Mesh, (m as Mesh) != null, Mesh(m).name];
        } }
      }`,
    });
    expect(main.test()).toEqual(["a", 3, true, true, "a"]);
  });

  it("curinga vira namespace e default: true usa o export default", () => {
    const { main } = execute(
      {
        "Main.sts": `package {
          import fake.*;
          import ver.ver;
          public class Main { public function test():Array {
            var m:fake.Mesh = new fake.Mesh(); return [m.name, fake.sum(2, 2), ver];
          } }
        }`,
      },
      { packages: { fake: "fakelib", ver: { module: "fakelib", default: true } } },
    );
    expect(main.test()).toEqual(["mesh", 4, "1.2.3"]);
  });

  it("sintaxe ES de import passa direto e nomes iguais em módulos diferentes não colidem", () => {
    const { main } = execute({
      "Main.sts": `package {
        import version, { Mesh as M, sum, Options } from "fakelib";
        import * as lib from "fakelib";
        public class Main { public function test():Array {
          var o:Options = { fast: true };
          return [new M("es").name, sum(1, 1), lib.sum(3, 3), version, new Other().value(), o.fast];
        } }
      }`,
      "Other.sts": `package {
        import { sum as M } from "fakelib";
        public class Other { public function value():Number { return M(10, 5); } }
      }`,
    });
    expect(main.test()).toEqual(["es", 2, 6, "1.2.3", 15, true]);
  });

  it("esm mantém imports ES externos ao bundle", () => {
    const result = compile(
      {
        "Main.sts": `package {
          import fake.Mesh;
          import version from "fakelib";
          import * as lib from "fakelib";
          public class Main extends Mesh { public function test():String { return version + lib.sum(1, 2); } }
        }`,
      },
      "Main.sts",
      "esm",
      options,
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain('import { Mesh } from "fakelib";');
    expect(result.code).toContain('import version from "fakelib";');
    expect(result.code).toContain('import * as lib from "fakelib";');
  });

  it("classe .sts estende classe externa com this implícito", () => {
    const { main } = execute({
      "Main.sts": `package {
        import fake.Mesh;
        public class Main extends Mesh {
          public var steps:int;
          public function Main() { super("hero"); move(2); position.x += 1; steps = position.x; }
          public function test():Array { var f:Function = move; f(4); return [name, position.x, steps]; }
        }
      }`,
    });
    expect(main.test()).toEqual(["hero", 7, 3]);
  });

  it("erro de tipo da biblioteca aparece no .sts", () => {
    const result = compile(
      { "Main.sts": `package {\n  import fake.sum;\n  public class Main { public function f():void {\n    sum("a", 1);\n  } }\n}` },
      "Main.sts",
      "esm",
      options,
    );
    expect(result.diagnostics).toMatchObject([{ file: "Main.sts", line: 4, column: 9, severity: "error" }]);
  });

  it("módulo sem tipos vira any: só aviso", () => {
    const { main, result } = (() => {
      const result = compile(
        {
          "Main.sts": `package {
            import three.Scene;
            import { helper } from "semtipos";
            public class Main extends Scene {
              public function test():Array { this.add(1); var s:Scene = this; return [this.count, helper(2)]; }
            }
          }`,
        },
        "Main.sts",
        "iife",
        { packages: { three: "three" }, globals: { three: "THREE", semtipos: "HELPERS" } },
      );
      const { runtime } = fakeRuntime();
      class Scene {
        count = 0;
        add(n: number) {
          this.count += n;
        }
      }
      const Main = new Function("StageScript", "THREE", "HELPERS", `return ${result.code}`)(runtime, { Scene }, { helper: (n: number) => n * 2 });
      return { main: new Main(), result };
    })();
    expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(result.diagnostics.map((d) => d.severity)).toEqual(["warning", "warning"]);
    expect(main.test()).toEqual([1, 4]);
  });

  it("iife sem global mapeado é erro claro", () => {
    const result = compile(
      { "Main.sts": `package { import fake.sum; public class Main { public var n:Number = sum(1, 2); } }` },
      "Main.sts",
      "iife",
      { resolveTypeFile, packages: { fake: "fakelib" } },
    );
    expect(result.code).toBe("");
    expect(result.diagnostics[0]!.message).toContain('globals: { "fakelib"');
  });

  it("sintaxe moderna passa intacta: async/await, arrows e template strings", async () => {
    const { main } = execute({
      "Main.sts": `package {
        import fake.later;
        public class Main {
          private var n:int = 2;
          public async function load():Promise<String> {
            var a:Number = await later(n);
            const twice = (v:Number):Number => v * n;
            var list:Array = [1, 2].map(x => twice(x));
            return \`got \${a} \${list.join()} \${ { k: n }.k } \${\`in \${n}\`}\`;
          }
        }
      }`,
    });
    await expect(main.load()).resolves.toBe("got 2 2,4 2 in 2");
  });

  it("declarations devolve um .d.ts utilizável pelo TypeScript", () => {
    const result = compile(
      {
        "game/Main.sts": `package game {
          import stagescript.display.Sprite;
          import fake.Mesh;
          public class Main extends Sprite {
            public var hp:int; public var hero:Hero;
            public function make():Mesh { return new Mesh(); }
          }
        }`,
        "game/Hero.sts": `package game { public class Hero implements IThing { public function hi(n:uint):String { return ""; } } }`,
        "game/IThing.sts": `package game { public interface IThing { function hi(n:uint):String; } }`,
      },
      "game/Main.sts",
      "esm",
      { ...options, declarations: true },
    );
    expect(result.diagnostics).toEqual([]);
    const files: Record<string, string> = {
      "/main.d.ts": result.dts!,
      "/use.ts": `import Main, { Hero } from "./main";
        const m = new Main(); const n: number = m.hp + m.x + m.make().position.x; const s: string = new Hero().hi(n); m.hero = new Hero();`,
      "/node_modules/stagescript/index.d.ts": typeFiles["stagescript.d.ts"]!.replace(/declare module "stagescript" \{([\s\S]*)\}/, "$1"),
      ...Object.fromEntries(Object.entries(fakeTypes).map(([k, v]) => ["/" + k, v])),
    };
    const lib = (name: string) => typeFiles[name.slice(name.lastIndexOf("/") + 1)];
    const read = (name: string) => files[name] ?? (name.startsWith("/lib/") ? lib(name) : undefined);
    const config: ts.CompilerOptions = { noEmit: true, strict: false, types: [], lib: ["lib.es2022.d.ts"], module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler };
    const host: ts.CompilerHost = {
      getSourceFile: (name, version) => (read(name) === undefined ? undefined : ts.createSourceFile(name, read(name)!, version, true)),
      getDefaultLibFileName: () => "/lib/lib.d.ts",
      getDefaultLibLocation: () => "/lib",
      writeFile: () => {},
      getCurrentDirectory: () => "/",
      getCanonicalFileName: (f) => f,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => "\n",
      fileExists: (f) => read(f) !== undefined,
      readFile: read,
    };
    const program = ts.createProgram({ rootNames: ["/use.ts"], options: config, host });
    expect(ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"))).toEqual([]);
  });
});
