// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Bitmap } from "../src/display/Bitmap";
import { BitmapData } from "../src/display/BitmapData";
import { Library } from "../src/display/Library";
import { MovieClip } from "../src/display/MovieClip";
import { SimpleButton } from "../src/display/SimpleButton";
import { Sprite } from "../src/display/Sprite";
import { Stage } from "../src/display/Stage";
import { Event } from "../src/events/Event";
import { TextEvent } from "../src/events/TextEvent";
import { TextField } from "../src/text/TextField";
import { TextFormat } from "../src/text/TextFormat";

afterEach(() => {
  document.body.innerHTML = "";
  Library.clear();
  vi.unstubAllGlobals();
});

describe("htmlText: entidades e marcação malformada", () => {
  const texto = (html: string) => {
    const t = new TextField();
    t.htmlText = html;
    return t;
  };

  it("decodifica entidades nomeadas e numéricas e mantém as desconhecidas", () => {
    expect(texto("&lt;&#65;&#x42;&quot;&apos;&gt;&nada;&#x110000;").text).toBe("<AB\"'>&nada;&#x110000;");
  });

  it("um < solto é texto, e fechar uma tag fecha também as abertas dentro dela", () => {
    expect(texto("a < b").text).toBe("a < b");
    const t = texto("<b><i>x</b>y");
    expect(t.getTextFormat(1)).toMatchObject({ bold: false, italic: false });
  });

  it("parágrafo com alinhamento, link e tamanho relativo de fonte", () => {
    const t = texto(`<p>a</p><p align="CENTER"><a href='u?a=1&amp;b=2' target=_blank>c</a><font size="+4" face=Arial>d</font></p>`);
    expect(t.text).toBe("a\ncd");
    expect(t.getTextFormat(2)).toMatchObject({ align: "center", url: "u?a=1&b=2", target: "_blank" });
    expect(t.getTextFormat(3)).toMatchObject({ font: "Arial", size: 16 });
  });

  it("o htmlText gerado volta a produzir o mesmo texto e a mesma formatação", () => {
    const original = texto(`<b>a&lt;</b><i><u>b</u></i><br><a href="x">"c"</a>`);
    const volta = texto(original.htmlText);
    expect(volta.text).toBe('a<b\n"c"');
    expect([volta.getTextFormat(0).bold, volta.getTextFormat(2).italic, volta.getTextFormat(2).underline]).toEqual([true, true, true]);
    expect(volta.getTextFormat(4).url).toBe("x");
  });
});

describe("TextField: edição e índices", () => {
  it("replaceText limita os índices e usa o formato do ponto de entrada", () => {
    const t = new TextField();
    t.text = "abcd";
    t.setTextFormat(new TextFormat(null, null, null, true), 1, 3);
    t.replaceText(1, 3, "XY");
    expect([t.text, t.getTextFormat(1, 3).bold]).toEqual(["aXYd", true]);
    t.replaceText(-5, 1, "");
    t.replaceText(99, 100, "!");
    expect(t.text).toBe("XYd!");
  });

  it("intervalo de formato inválido é RangeError", () => {
    const t = new TextField();
    t.text = "ab";
    expect(() => t.getTextFormat(0, 3)).toThrow(RangeError);
    expect(() => t.setTextFormat(new TextFormat(), 2, 1)).toThrow(RangeError);
    // sem texto não há intervalo a validar: vale o formato padrão do campo
    const vazio = new TextField();
    vazio.defaultTextFormat = new TextFormat("serif", 20);
    expect(vazio.getTextFormat()).toMatchObject({ font: "serif", size: 20 });
  });

  it("largura e altura negativas são ignoradas", () => {
    const t = new TextField();
    t.width = -1;
    t.height = NaN;
    expect([t.width, t.height]).toEqual([100, 100]);
  });

  it("restrict só com ^ aceita tudo menos o listado, e \\ escapa o hífen", () => {
    const t = new TextField();
    t.restrict = "^a-c";
    t._userInput("abcd-e");
    expect(t.text).toBe("d-e");
    t.restrict = "0-9\\-";
    t._userInput("1-2x");
    expect(t.text).toBe("1-2");
  });

  it("TEXT_INPUT leva só o que foi acrescentado; apagar avisa apenas CHANGE", () => {
    const t = new TextField();
    const vistos: string[] = [];
    t.addEventListener(TextEvent.TEXT_INPUT, (e: any) => vistos.push(`+${e.text}`));
    t.addEventListener(Event.CHANGE, () => vistos.push("change"));
    t._userInput("ab");
    t._userInput("abc");
    t._userInput("a");
    t._userInput("a");
    expect(vistos).toEqual(["+ab", "change", "+c", "change", "change"]);
  });
});

describe("TextField de entrada no palco", () => {
  const montar = () => {
    const canvas = document.createElement("canvas");
    canvas.getContext = () => null;
    document.body.appendChild(canvas);
    const stage = new Stage(canvas);
    const t = new TextField();
    t.type = "input";
    t.text = "oi";
    stage.addChild(t);
    const campo = () => document.querySelector<HTMLInputElement>("input, textarea");
    return { stage, t, campo };
  };

  it("cria um input sobre o canvas, sincroniza os dois lados e remove ao sair do palco", () => {
    const { stage, t, campo } = montar();
    t.x = 30;
    t._advanceFrame();
    expect([campo()!.value, campo()!.style.left, campo()!.style.display]).toEqual(["oi", "30px", "block"]);
    campo()!.value = "olá";
    campo()!.dispatchEvent(new window.Event("input"));
    expect(t.text).toBe("olá");
    campo()!.dispatchEvent(new window.Event("focus"));
    expect(stage.focus).toBe(t);
    t.text = "novo";
    expect(campo()!.value).toBe("novo");
    t.visible = false;
    t._advanceFrame();
    expect(campo()!.style.display).toBe("none");
    stage.removeChild(t);
    expect(campo()).toBeNull();
  });

  it("multiline usa textarea, senha usa type password e deixar de ser input remove o campo", () => {
    const { t, campo } = montar();
    t.displayAsPassword = true;
    t._advanceFrame();
    expect(campo()!.type).toBe("password");
    t.multiline = true;
    t._advanceFrame();
    expect(campo()!.tagName).toBe("TEXTAREA");
    t.type = "dynamic";
    expect(campo()).toBeNull();
  });
});

describe("Library: aplicação de símbolos e erros", () => {
  it("símbolo inexistente, mídia fora de MovieClip e alvo sem addChild são erros", () => {
    expect(() => Library.create("nada")).toThrow(ReferenceError);
    Library.define("filme", { video: "a.mp4" });
    expect(() => Library.attach(new Sprite(), "filme")).toThrow(TypeError);
    Library.define("vazio", { frames: [null] });
    expect(() => Library.attach({}, "vazio")).toThrow("não pode ser aplicado");
  });

  it("Bitmap recebe o bitmap do quadro 1, inteiro ou uma região da folha", () => {
    const folha = Library.sliceSheet(new BitmapData(20, 10), { frameWidth: 10, frameHeight: 10 });
    Library.defineFromSheet("tiras", folha, { frames: [1] });
    const b = new Bitmap();
    Library.attach(b, "tiras");
    expect(b.bitmapData).toBe(folha.bitmapData);
    expect(b.width).toBe(10);
    const inteiro = new BitmapData(3, 3);
    Library.define("foto", { frames: [inteiro] });
    Library.attach(b, "foto");
    expect(b.bitmapData).toBe(inteiro);
  });

  it("sliceSheet recusa tamanho inválido e defineFromSheet recusa quadro fora da folha", () => {
    const data = new BitmapData(20, 10);
    expect(() => Library.sliceSheet(data, { frameWidth: 0, frameHeight: 10 })).toThrow(RangeError);
    const folha = Library.sliceSheet(data, { frameWidth: 10, frameHeight: 10, count: 99 });
    expect(folha.frames).toHaveLength(2);
    expect(() => Library.defineFromSheet("x", folha, { frames: [2] })).toThrow(RangeError);
  });

  it("loadSpriteSheet rejeita quando a imagem falha", async () => {
    vi.stubGlobal("Image", class {
      onerror: (() => void) | null = null;
      set src(_v: string) { queueMicrotask(() => this.onerror!()); }
    });
    await expect(Library.loadSpriteSheet("falta.png", { frameWidth: 1, frameHeight: 1 })).rejects.toThrow("falta.png");
  });

  it("link instancia a classe vinculada uma única vez", () => {
    class Heroi extends MovieClip {}
    Library.define("h", { frames: [null, null] });
    Library.link("h", Heroi);
    const h = Library.create<Heroi>("h");
    expect([h instanceof Heroi, h.totalFrames, Library.has("h"), Library.get("x")]).toEqual([true, 2, true, null]);
  });
});

describe("SimpleButton", () => {
  it("mostra o estado conforme o mouse e volta ao normal quando desabilitado", () => {
    const [up, over, down] = [new Sprite(), new Sprite(), new Sprite()];
    const b = new SimpleButton(up, over, down);
    const visivel = () => b._displayChildren()[0];
    expect([visivel(), b._cursor()]).toEqual([up, "pointer"]);
    b._mouseState = "over";
    expect(visivel()).toBe(over);
    b._mouseState = "down";
    expect(visivel()).toBe(down);
    b.enabled = false;
    expect([visivel(), b._cursor()]).toEqual([up, null]);
    expect(up.parent).toBeNull();
    expect(new SimpleButton()._displayChildren()).toEqual([]);
  });
});
