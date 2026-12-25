// @vitest-environment happy-dom
/** Nível 3 (experimental): classes `.sts` que são componentes React, compiladas e executadas. */
// @ts-ignore -- node só nos testes
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
// @ts-ignore
import { join } from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Component } from "../src/react";
import { act, cleanup, compile, h, load, mount, React } from "./r-support";

afterEach(cleanup);

const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
const click = async (element: Element | null) => {
  await act(async () => (element as HTMLElement).click());
  await flush();
};

/** digita como o navegador: o React observa o setter nativo de `value` */
async function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
}

const CONTADOR = `package {
  import stagescript.events.Event;
  import stagescript.react.Component;

  public class Contador extends Component {
    public var passo:int = 1;
    public var log:Array;
    private var total:int;
    protected var renders:int;
    private var montado:Boolean = false;

    public function Contador() {
      addEventListener(Event.ADDED_TO_STAGE, entrou);
      addEventListener(Event.REMOVED_FROM_STAGE, saiu);
    }

    private function entrou(e:Event):void { montado = true; log.push("entrou"); }
    private function saiu(e:Event):void { log.push("saiu"); }

    private function somar():void {
      total += passo;
      total++;
      total = total + 1;
      total--;
    }

    override protected function update(prevProps:Object):void {
      log.push("update:" + (prevProps ? prevProps.passo : "-"));
    }

    override public function render():* {
      log.push("render");
      return <div className="contador">
        <button onClick={somar}>+{passo}</button>
        <output>{total}</output>
        {montado && <em>montado, it's "ok" // não é comentário</em>}
      </div>;
    }
  }
}`;

describe("contador", () => {
  it("re-renderiza por atribuição, em lote, com ciclo de vida e props", async () => {
    const Contador = load({ "Contador.sts": CONTADOR }, "Contador.sts");
    const log: string[] = [];
    const ref = React.createRef<any>();
    const view = await mount(h(Contador, { passo: 2, log, ref }));
    await flush();
    expect(Contador.prototype).toBeInstanceOf(React.Component);
    expect(ref.current).toBeInstanceOf(Component);
    // monta, ADDED_TO_STAGE muda o estado e isso gera um segundo render
    expect(log).toEqual(["render", "entrou", "update:-", "render", "update:2"]);
    expect(view.container.querySelector("em")!.textContent).toBe(`montado, it's "ok" // não é comentário`);

    log.length = 0;
    await click(view.container.querySelector("button"));
    expect(view.container.querySelector("output")!.textContent).toBe("3"); // passo (2) + 1 + 1 - 1
    expect(log).toEqual(["render", "update:2"]); // quatro atribuições, um render

    log.length = 0;
    await view.render(h(Contador, { passo: 10, log, ref }));
    expect(view.container.querySelector("button")!.textContent).toBe("+10");
    expect(log).toEqual(["render", "update:2"]);
    await click(view.container.querySelector("button"));
    expect(view.container.querySelector("output")!.textContent).toBe("14"); // 3 + 10 + 1 + 1 - 1

    // prop retirada volta ao padrão do campo
    await view.render(h(Contador, { log, ref }));
    expect(view.container.querySelector("button")!.textContent).toBe("+1");

    log.length = 0;
    await view.unmount();
    expect(log).toEqual(["saiu"]);
  });

  it("StrictMode: monta, desmonta e monta; o estado continua funcionando", async () => {
    const Contador = load({ "Contador.sts": CONTADOR }, "Contador.sts");
    const log: string[] = [];
    const view = await mount(h(Contador, { log }), true);
    await flush();
    expect(log.filter((l) => l === "entrou" || l === "saiu")).toEqual(["entrou", "saiu", "entrou"]);
    await click(view.container.querySelector("button"));
    expect(view.container.querySelector("output")!.textContent).toBe("2");
  });
});

const LISTA = `package {
  import stagescript.react.Component;

  public class Lista extends Component {
    private var itens:Vector.<String> = new Vector.<String>();
    private var texto:String = "";

    private function digitar(e:*):void { texto = e.target.value; }

    private function adicionar():void {
      itens.push(texto); // mutação: não re-renderiza sozinha
      texto = "";
    }

    public function somente_push(valor:String):void { itens.push(valor); }
    public function redesenhar():void { invalidate(); }

    override public function render():* {
      return <>
        <input value={texto} onChange={digitar}/>
        <button onClick={adicionar}>ok</button>
        <ul>{itens.map(function(item:String, i:int):* { return <li key={i}>{item}</li>; })}</ul>
      </>;
    }
  }
}`;

describe("lista com campo de texto", () => {
  it("o campo controlado acompanha o estado; push só aparece após atribuição ou invalidate()", async () => {
    const Lista = load({ "Lista.sts": LISTA }, "Lista.sts");
    const ref = React.createRef<any>();
    const view = await mount(h(Lista, { ref }));
    const input = view.container.querySelector("input")!;
    const items = () => [...view.container.querySelectorAll("li")].map((li) => li.textContent);
    await type(input, "pão");
    expect(input.value).toBe("pão");
    await click(view.container.querySelector("button"));
    expect(input.value).toBe("");
    expect(items()).toEqual(["pão"]);

    await act(async () => ref.current.somente_push("leite"));
    await flush();
    expect(items()).toEqual(["pão"]);
    await act(async () => ref.current.redesenhar());
    await flush();
    expect(items()).toEqual(["pão", "leite"]);
  });
});

const FAMILIA = {
  "ui/Pai.sts": `package ui {
  import stagescript.react.Component;

  public class Pai extends Component {
    private var nome:String = "Ana";
    private var toques:int;

    private function tocar():void { toques++; }
    private function trocar():void { nome = "Bia"; }

    override public function render():* {
      return <section>
        <button id="trocar" onClick={trocar}>trocar</button>
        <Filho nome={nome} aoTocar={tocar}/>
        <p>{toques}</p>
      </section>;
    }
  }
}`,
  "ui/Filho.sts": `package ui {
  import stagescript.react.Component;

  public class Filho extends Component {
    public var nome:String;
    public var aoTocar:Function;

    override public function render():* {
      return <button className="filho" data-nome={nome} onClick={aoTocar}>oi {nome}</button>;
    }
  }
}`,
};

describe("pai e filho em .sts", () => {
  it("o pai passa props e callbacks; o filho (mesmo pacote) não precisa de import", async () => {
    const Pai = load(FAMILIA, "ui/Pai.sts");
    const view = await mount(h(Pai));
    const filho = () => view.container.querySelector(".filho")!;
    expect(filho().textContent).toBe("oi Ana");
    await click(filho());
    expect(view.container.querySelector("p")!.textContent).toBe("1");
    await click(view.container.querySelector("#trocar"));
    expect(filho().textContent).toBe("oi Bia");
  });

  it("herança soma props e estado", async () => {
    const Caixa = load(
      {
        "Caixa.sts": `package {
  public class Caixa extends Base {
    public var extra:String = "e";
    private var n:int;
    public function tocar():void { n++; visto++; }
    override public function render():* { return <b>{titulo}{extra}{n}{visto}</b>; }
  }
}`,
        "Base.sts": `package {
  import stagescript.react.Component;
  public class Base extends Component {
    public var titulo:String = "t";
    protected var visto:int;
    override public function render():* { return null; }
  }
}`,
      },
      "Caixa.sts",
    );
    const ref = React.createRef<any>();
    const view = await mount(h(Caixa, { titulo: "T", ref }));
    await act(async () => ref.current.tocar());
    await flush();
    expect(view.container.textContent).toBe("Te11");
  });
});

describe("compilação", { timeout: 60_000 }, () => {
  const errors = (body: string) =>
    compile({ "A.sts": `package {\n  import stagescript.react.Component;\n  public class A extends Component {\n${body}\n  }\n}` }, "A.sts")
      .diagnostics.filter((d) => d.severity === "error");

  it("erro dentro da marcação aponta a linha do .sts", () => {
    const [error] = errors(`    private var n:int;
    override public function render():* {
      return <div>
        {n.naoExiste()}
      </div>;
    }`);
    expect(error).toMatchObject({ file: "A.sts", line: 7 });
  });

  it("nomes reservados pelo React", () => {
    expect(errors("    public var state:int;")[0]!.message).toContain("reservado");
  });

  it("`<` de comparação, Vector e genéricos continuam código", () => {
    const Main = load({
      "Main.sts": `package {
  public class Main {
    public function test(a:int, b:int):Array {
      var v:Vector.<int> = new <int>[1, 2];
      var id = <T>(x:T):T => x;
      var menor:Boolean = (a < b) && a < v[1];
      return [menor, id(v.length), a<b];
    }
  }
}`,
    });
    expect(new Main().test(1, 2)).toEqual([true, 2, true]);
  });

  it("o .d.ts dá tipos às props num app TSX", () => {
    const result = compile(FAMILIA, "ui/Filho.sts", { format: "esm", declarations: true });
    expect(result.diagnostics).toEqual([]);
    const counter = compile({ "Contador.sts": CONTADOR }, "Contador.sts", { format: "esm", declarations: true });

    const repo: string = join(import.meta.dirname, "..");
    const dir: string = mkdtempSync(join(repo, "node_modules/.r-tsx-"));
    try {
      writeFileSync(join(dir, "Contador.d.sts.ts"), counter.dts!);
      // um arquivo por caso e um programa só: verificar o DOM e os tipos do React a cada caso custava segundos
      const casos = {
        certo: `<Contador passo={2} log={[]} ref={(c) => c?.invalidate()} key="k" />`,
        tipo: `<Contador passo="dois" />`,
        inexistente: `<Contador naoExiste={1} />`,
        privado: `<Contador total={1} />`,
      };
      const arquivo = (caso: string) => join(dir, `${caso}.tsx`);
      for (const [caso, jsx] of Object.entries(casos)) {
        writeFileSync(arquivo(caso), `import Contador from "./Contador.sts";\nexport const a = ${jsx};\n`);
      }
      const program = ts.createProgram(Object.keys(casos).map(arquivo), {
        strict: true,
        noEmit: true,
        skipLibCheck: false,
        // só as libs do próprio TypeScript ficam sem verificação; o `.d.ts` gerado continua verificado
        skipDefaultLibCheck: true,
        allowArbitraryExtensions: true,
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        target: ts.ScriptTarget.ES2022,
        lib: ["lib.es2022.d.ts", "lib.dom.d.ts"],
        types: [],
        paths: {
          stagescript: [join(repo, "src/index.ts")],
          "stagescript/react": [join(repo, "src/react/index.ts")],
        },
      });
      const todos = ts.getPreEmitDiagnostics(program);
      const texto = (d: ts.Diagnostic) => ts.flattenDiagnosticMessageText(d.messageText, "\n");
      const check = (caso: keyof typeof casos) => todos.filter((d) => d.file?.fileName.endsWith(`/${caso}.tsx`)).map(texto);
      // nada fora dos casos: o `.d.ts` gerado e o runtime passam no verificador de tipos
      expect(todos.filter((d) => !d.file?.fileName.endsWith(".tsx")).map(texto)).toEqual([]);
      expect(check("certo")).toEqual([]);
      expect(check("tipo").join()).toContain("not assignable");
      expect(check("inexistente").join()).toContain("naoExiste");
      expect(check("privado").join()).toContain("total");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("componente sem render diz o que falta", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    class Vazio extends Component {}
    await expect(mount(h(Vazio as any))).rejects.toThrow("override public function render");
    vi.restoreAllMocks();
  });
});

describe("stsc --sts-types", { timeout: 120_000 }, () => {
  it("escreve Classe.d.sts.ts ao lado do fonte, sem despejar o código", async () => {
    // @ts-ignore -- node só nos testes
    const { spawnSync } = await import("node:child_process");
    // @ts-ignore
    const { readFileSync } = await import("node:fs");
    const repo: string = join(import.meta.dirname, "..");
    const dir: string = mkdtempSync(join(repo, "node_modules/.r-stsc-"));
    try {
      writeFileSync(join(dir, "Contador.sts"), CONTADOR);
      const run = spawnSync("node", [join(repo, "bin/stsc.mjs"), join(dir, "Contador.sts"), "--sts-types"], { encoding: "utf8" });
      expect([run.status, run.stdout, run.stderr]).toEqual([0, "", ""]);
      expect(readFileSync(join(dir, "Contador.d.sts.ts"), "utf8")).toContain("passo?: int");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
