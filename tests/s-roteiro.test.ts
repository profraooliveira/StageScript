// @vitest-environment happy-dom
/** Modo roteiro: roteiros compilados e executados. */
import { describe, expect, it } from "vitest";
import { load, runtime, start } from "./s-roteiro-apoio";

describe("roteiro", () => {
  it("vira uma classe pública com o nome do arquivo, que estende Sprite", () => {
    const { Main } = load({ "Main.sts": "trace('oi');" });
    expect(Main.name).toBe("Main");
    expect(Object.getPrototypeOf(Main)).toBe(runtime.Sprite);
    expect(runtime.getQualifiedClassName(new Main())).toBe("Main");
  });

  it("sem `extends`, um `Sprite` do projeto não troca a base do roteiro", () => {
    const { main, log } = start({
      "Main.sts": `trace("rodou");`,
      "Sprite.sts": "package { public class Sprite {} }",
    });
    expect(log).toEqual(["rodou"]);
    expect(Object.getPrototypeOf(main.constructor)).toBe(runtime.Sprite);

    // no código continua valendo o do projeto; só a base é a do runtime
    const usando = start({
      "Main.sts": `var meu:Sprite = new Sprite();\ntrace(meu.marca);`,
      "Sprite.sts": `package { public class Sprite { public var marca:String = "do projeto"; } }`,
    });
    expect(usando.log).toEqual(["do projeto"]);
    expect(Object.getPrototypeOf(usando.main.constructor)).toBe(runtime.Sprite);
  });

  it("o nome não muda de caixa e o nome qualificado segue a pasta", () => {
    const { Main } = load({ "jogo/fase.sts": "var n:int = 1;" }, "jogo/fase.sts");
    expect(Main.name).toBe("fase");
    expect(runtime.getQualifiedClassName(new Main())).toBe("jogo::fase");
  });

  it("instruções rodam uma vez, em ordem, só quando a instância entra no palco", () => {
    const { Main, log } = load({
      "Main.sts": `trace("um");
trace("dois: " + (stage != null));
var n:int = 3.9
trace("três " + n)
trace("root " + (root != null));`,
    });
    const main = new Main();
    expect(log).toEqual([]);
    const { stage } = runtime.run(runtime.Sprite, null);
    stage.addChild(main);
    expect(log).toEqual(["um", "dois: true", "três 3", "root true"]);
    stage.removeChild(main);
    stage.addChild(main);
    expect(log).toHaveLength(4);
  });

  it("stage e stage.stageWidth já valem na classe de documento", () => {
    const { log } = start({ "Main.sts": `trace(stage.stageWidth >= 0); trace(this.stage == stage);` });
    expect(log).toEqual(["true", "true"]);
  });

  it("var e const soltos são campos, com o valor na ordem do texto", () => {
    const { main, log } = start({
      "Main.sts": `var a:int = 1, b:int, c = "x";
const N:int = 10;
let d:Number;
trace(a + " " + b + " " + c + " " + N + " " + d + " " + ver());
a += 2.5;
function ver():int { return a + N; }
trace(a);`,
    });
    expect(log).toEqual(["1 0 x 10 NaN 11", "3"]);
    expect([main.a, main.b, main.c, main.N]).toEqual([3, 0, "x", 10]);
  });

  it("vírgula dentro de comentário não separa declaradores", () => {
    const { main } = start({ "Main.sts": "var a:int = 3 /* x, y */, b:int = 1 // z, w\n , c:int = 2;" });
    expect([main.a, main.b, main.c]).toEqual([3, 1, 2]);
  });

  it("um valor posto antes de entrar no palco fica só quando não há valor inicial", () => {
    const { Main } = load({ "Main.sts": "var nivel:int = 1;\nvar vidas:int;" });
    const main = new Main();
    main.nivel = 5;
    main.vidas = 2;
    runtime.run(runtime.Sprite, null).stage.addChild(main);
    expect([main.nivel, main.vidas]).toEqual([1, 2]);
  });

  it("function solta é método vinculado e pode ser chamada antes de declarada", () => {
    const { main, stage } = start({
      "Main.sts": `import stagescript.events.Event;
var n:int;
dobrar();
addEventListener("tic", contar);
var guardada:Function = contar;
function contar(e:Event = null):void { n++; }
function dobrar():void { n = 10; }`,
    });
    main.dispatchEvent(new runtime.Event("tic"));
    main.guardada();
    const solta = main.contar;
    expect(main.n).toBe(12);
    expect(typeof solta).toBe("function");
    expect(stage.contains(main)).toBe(true);
  });

  it("this é a instância e os membros herdados dispensam prefixo, em qualquer função", () => {
    const { main } = start({
      "Main.sts": `import stagescript.display.Sprite;
var bola:Sprite = new Sprite();
addChild(bola);
x = 4;
this.y = x + 1;
var mover:Function = function():void { bola.x += x; };
var total:int = [1, 2].reduce(function(s:int, v:int):int { return s + v + x; }, 0);
[1, 2].forEach(v => bola.y += v);
function dentro():void {
  var f:Function = function():void { bola.x++; y++; };
  f();
}
mover();
dentro();
for (var i:int = 0; i < 2; i++) { var g:Function = function():void { bola.x += 100; }; g(); }`,
    });
    expect(main.numChildren).toBe(1);
    expect([main.x, main.y, main.total]).toEqual([4, 6, 11]);
    expect([main.bola.x, main.bola.y]).toEqual([205, 3]);
  });

  it("usa import explícito e classes e interfaces de outros arquivos", () => {
    const { log } = start({
      "Main.sts": `import stagescript.display.MovieClip;
import util.IFala;
import util.Cao;
var bicho:IFala = new Cao();
trace(bicho.falar() + " " + (bicho is IFala) + " " + new MovieClip().currentFrame);`,
      "util/IFala.sts": "package util { public interface IFala { function falar():String; } }",
      "util/Cao.sts": "package util { public class Cao implements IFala { public function falar():String { return 'au'; } } }",
    });
    expect(log).toEqual(["au true 1"]);
  });

  it("um roteiro pode ser instanciado por outro código", () => {
    const { main, log } = start({
      "Main.sts": `var fase:Fase1 = new Fase1();
fase.nivel = 7;
trace("antes");
fase.iniciar();
addChild(fase);
trace("depois " + fase.nivel);`,
      "Fase1.sts": `var nivel:int;
function iniciar():void { trace("iniciar " + nivel); }
trace("fase no palco " + nivel);`,
    });
    expect(log).toEqual(["antes", "iniciar 7", "fase no palco 7", "depois 7"]);
    expect(main.fase.parent).toBe(main);
  });

  it("await vale nas instruções soltas e no valor inicial", async () => {
    const { main, log } = start({
      "Main.sts": `trace("antes");
const N:int = await carregar(), g:Function = function():void { x++; };
await (espera());
g();
trace("depois " + N + " " + x);
async function carregar():int { return 3.5; }
function espera():Promise<int> { return Promise.resolve(1); }`,
    });
    expect(log).toEqual(["antes"]);
    expect(main.N).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(log).toEqual(["antes", "depois 3 1"]);
  });

  it("return encerra o roteiro", () => {
    const { log } = start({ "Main.sts": "trace(1);\nif (stage) return;\ntrace(2);\nvar a:int = 3;\ntrace(a);" });
    expect(log).toEqual(["1"]);
  });

  it("extends troca a base: runtime ou classe do projeto, antes ou depois dos imports", () => {
    const sources = {
      "Main.sts": `extends MovieClip;
import stagescript.display.MovieClip;
trace(currentFrame);`,
    };
    const movie = start(sources);
    expect(movie.main).toBeInstanceOf(runtime.MovieClip);
    expect(movie.log).toEqual(["1"]);

    const own = start({
      "Main.sts": `import base.Tela;
extends Tela;
trace(titulo + " " + saudar());
override function saudar():String { return "olá, " + super.saudar(); }`,
      "base/Tela.sts": `package base {
  import stagescript.display.Sprite;
  public class Tela extends Sprite {
    public var titulo:String = "tela";
    private var x2:int;
    public function saudar():String { return "mundo"; }
  }
}`,
    });
    expect(own.log).toEqual(["tela olá, mundo"]);
  });

  it("roteiro que estende roteiro roda o pai primeiro, depois o filho", () => {
    const { log } = start({
      "Main.sts": `extends Pai;
var filho:int = pai + 1;
trace("filho " + filho);`,
      "Pai.sts": `var pai:int = 1;
trace("pai " + pai);`,
    });
    expect(log).toEqual(["pai 1", "filho 2"]);
  });

  it("base HtmlSprite: liga campos por sts-name e roda quando o elemento está na página", async () => {
    const { Main, log } = load({
      "Main.sts": `extends HtmlSprite;
import stagescript.html.HtmlSprite;
import stagescript.html.HtmlText;
var titulo:HtmlText;
trace("no palco " + (stage != null) + " " + titulo.text);`,
    });
    const element = document.createElement("div");
    element.innerHTML = '<p sts-name="titulo">olá</p>';
    document.body.appendChild(element);
    new Main(element);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(log).toEqual(["no palco true olá"]);
    element.remove();
  });

  it("um projeto mistura roteiros e classes, e o .d.ts não mostra os nomes internos", async () => {
    const { compile } = await import("./s-roteiro-apoio");
    const result = compile(
      {
        "Main.sts": "var fase:int = 2;\nfunction abrir():void {}\nabrir();\nvar t:int = fase;",
      },
      "Main.sts",
      { declarations: true },
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.dts).toContain("fase: int");
    expect(result.dts).toContain("abrir(): void");
    expect(result.dts).not.toContain("__sts");
  });
});

describe("exemplo completo", () => {
  it("um roteiro com objeto, evento e função compila e roda", () => {
    const source = `var bola:Sprite = new Sprite();
bola.graphics.beginFill(0xff0000);
bola.graphics.drawCircle(0, 0, 20);
addChild(bola);

addEventListener(Event.ENTER_FRAME, onFrame);

function onFrame(e:Event):void { bola.x += 2; }
`;
    const { main } = start({ "Main.sts": source });
    expect(main.numChildren).toBe(1);
    const before = main.bola.x;
    main.dispatchEvent(new runtime.Event("enterFrame"));
    expect(main.bola.x).toBe(before + 2);
  });
});
