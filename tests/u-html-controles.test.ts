// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Rectangle } from "../src/geom/Rectangle";
import { Html } from "../src/html/Html";
import type { HtmlButton } from "../src/html/HtmlButton";
import type { HtmlForm } from "../src/html/HtmlForm";
import type { HtmlCanvas } from "../src/html/HtmlCanvas";
import type { HtmlDocument } from "../src/html/HtmlDocument";
import { HtmlEvent } from "../src/html/HtmlEvent";
import type { HtmlImage } from "../src/html/HtmlImage";
import type { HtmlInput } from "../src/html/HtmlInput";
import type { HtmlLink } from "../src/html/HtmlLink";
import type { HtmlList } from "../src/html/HtmlList";
import type { HtmlSelect } from "../src/html/HtmlSelect";
import type { HtmlSprite } from "../src/html/HtmlSprite";
import type { HtmlText } from "../src/html/HtmlText";
import type { HtmlVideo } from "../src/html/HtmlVideo";

function pega<T>(html: string): T {
  document.body.innerHTML = html;
  return Html.wrap(document.body.firstElementChild!) as unknown as T;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("campos e controles", () => {
  it("HtmlInput: text é o valor e os atributos do TextField viram os do input", () => {
    const campo = pega<HtmlInput>(`<input>`);
    const el = campo.element as HTMLInputElement;
    campo.text = "abc";
    expect([campo.value, el.value]).toEqual(["abc", "abc"]);
    campo.placeholder = "nome";
    campo.editable = false;
    campo.enabled = false;
    expect([el.placeholder, el.readOnly, el.disabled, campo.editable, campo.enabled]).toEqual(["nome", true, true, false, false]);
    campo.maxChars = 5;
    expect([el.getAttribute("maxlength"), campo.maxChars]).toEqual(["5", 5]);
    campo.maxChars = 0;
    expect([el.hasAttribute("maxlength"), campo.maxChars]).toEqual([false, 0]);
    campo.displayAsPassword = true;
    expect([el.type, campo.displayAsPassword]).toEqual(["password", true]);
    campo.displayAsPassword = false;
    expect(campo.type).toBe("text");
    campo.setSelection(1, 2);
    expect([el.selectionStart, el.selectionEnd]).toEqual([1, 2]);
  });

  it("HtmlInput: selected e checked são o mesmo estado", () => {
    const caixa = pega<HtmlInput>(`<input type="checkbox">`);
    caixa.selected = true;
    expect([caixa.checked, (caixa.element as HTMLInputElement).checked]).toEqual([true, true]);
  });

  it("HtmlSelect: itens, seleção e índice fora do intervalo", () => {
    const lista = pega<HtmlSelect>(`<select></select>`);
    expect(lista.selectedItem).toBeNull();
    lista.addItem("Um", "1");
    lista.addItem("Dois");
    lista.selectedIndex = 1;
    expect([lista.length, lista.value, lista.selectedItem]).toEqual([2, "Dois", { label: "Dois", data: "Dois" }]);
    lista.value = "1";
    expect(lista.selectedIndex).toBe(0);
    expect(() => lista.getItemAt(5)).toThrow(RangeError);
    expect(() => lista.removeItemAt(5)).toThrow(RangeError);
    lista.removeItemAt(0);
    expect(lista.getItemAt(0).label).toBe("Dois");
    lista.enabled = false;
    expect(lista.enabled).toBe(false);
    lista.removeAll();
    expect(lista.length).toBe(0);
  });

  it("HtmlList: addItem cria li com texto ou com o objeto dado", () => {
    const lista = pega<HtmlList>(`<ul></ul>`);
    lista.addItem("um");
    lista.addItem(Html.create("button"));
    expect(lista.length).toBe(2);
    expect(Array.from(lista.element.children, (c) => c.tagName)).toEqual(["LI", "LI"]);
    expect(lista.getItemAt(1).element.firstElementChild!.tagName).toBe("BUTTON");
    lista.removeItemAt(0);
    expect(lista.items).toHaveLength(1);
    lista.removeAll();
    expect(lista.length).toBe(0);
  });

  it("HtmlText: appendText acrescenta sem interpretar HTML; textColor é 0xRRGGBB", () => {
    const p = pega<HtmlText>(`<p><b>a</b></p>`);
    p.appendText("<i>");
    expect([p.length, p.element.querySelector("i")]).toEqual([4, null]);
    expect(p.element.querySelector("b")).not.toBeNull();
    p.textColor = 0x00ff10;
    expect(p.textColor).toBe(0x00ff10);
    p.element.style.color = "rgb(1, 2, 3)";
    expect(p.textColor).toBe(0x010203);
  });

  it("HtmlLink e HtmlImage escrevem nos atributos do elemento", () => {
    const link = pega<HtmlLink>(`<a></a>`);
    expect(link.href).toBe("");
    link.href = "#x";
    link.target = "_blank";
    const cliques: string[] = [];
    link.element.addEventListener("click", (e) => (e.preventDefault(), cliques.push("clique")));
    link.click();
    expect([link.element.getAttribute("href"), link.target, cliques]).toEqual(["#x", "_blank", ["clique"]]);

    const img = pega<HtmlImage>(`<img>`);
    expect(img.source).toBe("");
    img.src = "a.png";
    img.alt = "foto";
    expect([img.element.getAttribute("src"), img.source, img.alt]).toEqual(["a.png", "a.png", "foto"]);
  });

  it("HtmlCanvas: a resolução do bitmap é separada do tamanho na página e clear a apaga toda", () => {
    const tela = pega<HtmlCanvas>(`<canvas></canvas>`);
    tela.canvasWidth = 30;
    tela.canvasHeight = 20;
    const apagados: number[][] = [];
    (tela.canvas as any).getContext = () => ({ clearRect: (...a: number[]) => apagados.push(a) });
    tela.clear();
    expect(apagados).toEqual([[0, 0, 30, 20]]);
  });

  it("HtmlVideo: tempos em ms, volume limitado a 0..1 e stop volta ao começo", async () => {
    const video = pega<HtmlVideo>(`<video></video>`);
    const el = video.element as HTMLVideoElement;
    let pausas = 0;
    el.play = () => Promise.resolve();
    el.pause = () => void pausas++;
    video.source = "f.mp4";
    video.poster = "p.png";
    video.position = 1500;
    expect([el.getAttribute("src"), video.poster, el.currentTime, video.position]).toEqual(["f.mp4", "p.png", 1.5, 1500]);
    video.volume = 3;
    expect(video.volume).toBe(1);
    video.volume = -1;
    expect(video.volume).toBe(0);
    video.loop = true;
    video.muted = true;
    expect([el.loop, el.muted]).toEqual([true, true]);
    await video.play();
    video.stop();
    expect([pausas, el.currentTime]).toEqual([1, 0]);
    video.pause();
    expect(pausas).toBe(2);
  });
});

describe("página e contêiner", () => {
  it("HtmlDocument: título, taxa de quadros limitada e foco em qualquer elemento", () => {
    const pagina = Html.document as HtmlDocument;
    pagina.title = "Jogo";
    expect([document.title, pagina.title]).toEqual(["Jogo", "Jogo"]);
    const antes = pagina.frameRate;
    pagina.frameRate = 5000;
    expect(pagina.frameRate).toBe(1000);
    pagina.frameRate = -1;
    expect(pagina.frameRate).toBe(0.01);
    pagina.frameRate = antes;
    expect([pagina.stageWidth, pagina.stageHeight]).toEqual([window.innerWidth, window.innerHeight]);

    const caixa = pega<HtmlSprite>(`<div></div>`);
    expect(pagina.focus).toBeNull();
    pagina.focus = caixa;
    expect(document.activeElement).toBe(caixa.element);
    expect(pagina.focus).toBe(caixa);
    pagina.focus = null;
    expect(pagina.focus).toBeNull();
  });

  it("buttonMode mostra o cursor de mão só com useHandCursor", () => {
    const caixa = pega<HtmlSprite>(`<div><span></span></div>`);
    caixa.buttonMode = true;
    expect(caixa.element.style.cursor).toBe("pointer");
    caixa.useHandCursor = false;
    expect([caixa.element.style.cursor, caixa.useHandCursor, caixa.buttonMode]).toEqual(["", false, true]);
    caixa.mouseChildren = false;
    expect(caixa.mouseChildren).toBe(false);
    caixa.mouseChildren = true;
    expect(caixa.mouseChildren).toBe(true);
  });

  it("startDrag segue o mouse dentro dos limites até o stopDrag", () => {
    const caixa = pega<HtmlSprite>(`<div></div>`);
    const mover = (x: number, y: number) => {
      const e = new window.MouseEvent("mousemove", { clientX: x, clientY: y });
      Object.defineProperties(e, { pageX: { value: x }, pageY: { value: y } });
      document.dispatchEvent(e);
    };
    caixa.startDrag(false, new Rectangle(0, 0, 50, 40));
    mover(100, 100);
    expect([caixa.x, caixa.y]).toEqual([0, 0]);
    mover(130, 110);
    expect([caixa.x, caixa.y]).toEqual([30, 10]);
    mover(500, 0);
    expect([caixa.x, caixa.y]).toEqual([50, 0]);
    caixa.stopDrag();
    mover(100, 100);
    expect([caixa.x, caixa.y]).toEqual([50, 0]);
  });

  it("startDrag com lockCenter leva o centro ao ponteiro", () => {
    const caixa = pega<HtmlSprite>(`<div></div>`);
    vi.spyOn(caixa, "getBounds").mockReturnValue(new Rectangle(0, 0, 20, 10));
    caixa.startDrag(true);
    const e = new window.MouseEvent("mousemove");
    Object.defineProperties(e, { pageX: { value: 100 }, pageY: { value: 80 } });
    document.dispatchEvent(e);
    expect([caixa.x, caixa.y]).toEqual([90, 75]);
    caixa.stopDrag();
  });

  it("HtmlEvent.clone conserva detail e o evento nativo", () => {
    const nativo = {};
    const c = new HtmlEvent("x", true, true, { n: 1 }, nativo).clone();
    expect([c.type, c.bubbles, c.cancelable, c.detail, c.nativeEvent]).toEqual(["x", true, true, { n: 1 }, nativo]);
  });

  it("Html.map e unmap aceitam listas com vírgulas dentro de :is e atributos", () => {
    const Caixa = class extends (Html.create("div").constructor as any) {} as any;
    const seletor = 'div:is(.a, .b), [data-x="1,2"]';
    Html.map(seletor, Caixa);
    expect(pega<object>(`<div class="b"></div>`)).toBeInstanceOf(Caixa);
    expect(pega<object>(`<span data-x="1,2"></span>`)).toBeInstanceOf(Caixa);
    Html.unmap(seletor);
    expect(pega<object>(`<div class="b"></div>`)).not.toBeInstanceOf(Caixa);
  });
});

describe("botão e formulário", () => {
  it("HtmlButton: label é o texto e desabilitado não recebe clique", () => {
    const botao = pega<HtmlButton>(`<button></button>`);
    let cliques = 0;
    botao.element.addEventListener("click", () => cliques++);
    botao.label = "Jogar";
    botao.click();
    botao.enabled = false;
    botao.click();
    expect([botao.label, botao.enabled, cliques]).toEqual(["Jogar", false, 1]);
  });

  it("HtmlForm: getData junta nomes repetidos em Array; submit dispara o evento", () => {
    const form = pega<HtmlForm>(`<form><input name="a" value="1"><input name="b" value="2"><input name="b" value="3"></form>`);
    expect(form.getData()).toEqual({ a: "1", b: ["2", "3"] });
    form.action = "/x";
    form.method = "post";
    expect([form.action, form.method]).toEqual(["/x", "post"]);
    let envios = 0;
    form.element.addEventListener("submit", (e) => (e.preventDefault(), envios++));
    form.submit();
    expect(envios).toBe(1);
    const campo = form.element.querySelector("input")!;
    campo.value = "mudou";
    form.reset();
    expect(campo.value).toBe("1");
  });
});

describe("leitura de estado do elemento", () => {
  it("imagem, vídeo e campo informam o que o elemento diz", () => {
    const img = pega<HtmlImage>(`<img>`);
    Object.defineProperties(img.element, { naturalWidth: { value: 30 }, naturalHeight: { value: 20 }, complete: { value: true } });
    expect([img.naturalWidth, img.naturalHeight, img.complete]).toEqual([30, 20, true]);

    const video = pega<HtmlVideo>(`<video></video>`);
    Object.defineProperties(video.element, {
      videoWidth: { value: 640 }, videoHeight: { value: 360 }, duration: { value: 2.5 },
      paused: { value: false }, ended: { value: false },
    });
    expect([video.videoWidth, video.videoHeight, video.length, video.isPlaying, video.source]).toEqual([640, 360, 2500, true, ""]);

    const campo = pega<HtmlInput>(`<input value="abc">`);
    campo.type = "number";
    expect((campo.element as HTMLInputElement).type).toBe("number");
    campo.type = "text";
    campo.value = "xyz";
    campo.selectAll();
    expect([(campo.element as HTMLInputElement).selectionStart, (campo.element as HTMLInputElement).selectionEnd]).toEqual([0, 3]);
    campo.checked = false;
    expect([campo.checked, campo.selected, campo.enabled, campo.editable]).toEqual([false, false, true, true]);
  });
});
