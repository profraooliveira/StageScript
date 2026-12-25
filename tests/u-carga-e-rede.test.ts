import { afterEach, describe, expect, it, vi } from "vitest";
import { Bitmap } from "../src/display/Bitmap";
import { BitmapData } from "../src/display/BitmapData";
import { Loader } from "../src/display/Loader";
import { Event } from "../src/events/Event";
import { IOErrorEvent } from "../src/events/IOErrorEvent";
import { Rectangle } from "../src/geom/Rectangle";
import { navigateToURL } from "../src/net/navigateToURL";
import { SharedObject } from "../src/net/SharedObject";
import { URLLoader } from "../src/net/URLLoader";
import { URLRequest } from "../src/net/URLRequest";
import { URLVariables } from "../src/net/URLVariables";

afterEach(() => vi.unstubAllGlobals());

const next = (alvo: { addEventListener: (t: string, l: (e: Event) => void) => void }, tipo: string) =>
  new Promise<any>((resolve) => alvo.addEventListener(tipo, resolve));
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("Loader", () => {
  const imagens: any[] = [];
  const comImage = () => {
    imagens.length = 0;
    vi.stubGlobal("Image", class {
      naturalWidth = 4;
      naturalHeight = 3;
      src = "";
      crossOrigin = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() { imagens.push(this); }
    });
  };
  const registrar = (loader: Loader) => {
    const vistos: string[] = [];
    for (const tipo of ["progress", "init", "complete", "unload", "ioError"]) {
      loader.contentLoaderInfo.addEventListener(tipo, (e) => vistos.push(e.type));
    }
    return vistos;
  };

  it("imagem carregada vira um Bitmap filho, com tamanho e eventos em ordem", () => {
    comImage();
    const loader = new Loader();
    const vistos = registrar(loader);
    loader.load(new URLRequest("a.png"), { checkPolicyFile: true });
    expect([imagens[0].src, imagens[0].crossOrigin]).toEqual(["a.png", "anonymous"]);
    imagens[0].onload();
    expect(vistos).toEqual(["progress", "init", "complete"]);
    expect(loader.content).toBeInstanceOf(Bitmap);
    expect(loader.getChildAt(0)).toBe(loader.content);
    const info = loader.contentLoaderInfo;
    expect([info.width, info.height, info.bytesLoaded, info.bytesTotal, info.url]).toEqual([4, 3, 48, 48, "a.png"]);
    expect([info.loader, info.content]).toEqual([loader, loader.content]);
  });

  it("unload remove o conteúdo, zera as informações e avisa", () => {
    comImage();
    const loader = new Loader();
    loader.load(new URLRequest("a.png"));
    imagens[0].onload();
    const vistos = registrar(loader);
    loader.unload();
    expect(vistos).toEqual(["unload"]);
    const info = loader.contentLoaderInfo;
    expect([loader.numChildren, loader.content, info.content, info.width, info.bytesTotal]).toEqual([0, null, null, 0, 0]);
  });

  it("um load novo cancela o anterior: a resposta atrasada é ignorada", () => {
    comImage();
    const loader = new Loader();
    const vistos = registrar(loader);
    loader.load(new URLRequest("velha.png"));
    const { onload, onerror } = imagens[0];
    loader.load(new URLRequest("nova.png"));
    expect([imagens[0].src, imagens[0].onload]).toEqual(["", null]);
    onload();
    onerror();
    expect(vistos).toEqual([]);
    expect(loader.content).toBeNull();
  });

  it("falha de carga dispara IO_ERROR com o endereço", () => {
    comImage();
    const loader = new Loader();
    let texto = "";
    loader.contentLoaderInfo.addEventListener(IOErrorEvent.IO_ERROR, (e: any) => (texto = e.text));
    loader.load(new URLRequest("falta.png"));
    imagens[0].onerror();
    expect(texto).toBe("Error #2035: URL não encontrado: falta.png");
  });
});

describe("Bitmap: desenho, limites e toque", () => {
  const ctx = () => {
    const chamadas: unknown[][] = [];
    return { chamadas, imageSmoothingEnabled: true, drawImage: (...a: unknown[]) => chamadas.push(a.slice(1)) } as any;
  };
  const dados = () => Object.assign(new BitmapData(20, 10), {});

  it("sem bitmapData não desenha e tem limites vazios", () => {
    const b = new Bitmap();
    const c = ctx();
    b._renderSelf(c);
    expect(c.chamadas).toEqual([]);
    expect(b.width).toBe(0);
    expect(b._hitTestSelf(0, 0)).toBe(false);
  });

  it("a região de um quadro define desenho, limites e toque", () => {
    const data = dados();
    Object.defineProperty(data, "_source", { value: {} });
    const b = new Bitmap(data, "auto", false);
    const c = ctx();
    b._renderSelf(c);
    expect([b.width, b.height, c.imageSmoothingEnabled]).toEqual([20, 10, false]);
    b._sourceRect = new Rectangle(5, 0, 8, 6);
    b._renderSelf(c);
    expect(c.chamadas).toEqual([[0, 0], [5, 0, 8, 6, 0, 0, 8, 6]]);
    expect([b.width, b.height]).toEqual([8, 6]);
    expect([b._hitTestSelf(7, 5), b._hitTestSelf(8, 5), b._hitTestSelf(-1, 0)]).toEqual([true, false, false]);
  });
});

describe("URLLoader: pedido e falhas", () => {
  const espiar = (resposta: () => Response | Promise<Response> = () => new Response("ok")) => {
    const pedidos: Array<{ url: string; init: RequestInit & { headers: Headers } }> = [];
    vi.stubGlobal("fetch", async (url: string, init: any) => (pedidos.push({ url, init }), resposta()));
    return pedidos;
  };

  it("GET leva as variáveis na query, depois do que já houver nela", async () => {
    const pedidos = espiar();
    const request = new URLRequest("/busca?p=1");
    request.data = new URLVariables("q=a+b");
    await next(new URLLoader(request), Event.COMPLETE);
    expect(pedidos[0]!.url).toBe("/busca?p=1&q=a+b");
    expect(pedidos[0]!.init.body).toBeNull();
  });

  it("POST envia o corpo com o tipo de formulário e os cabeçalhos pedidos", async () => {
    const pedidos = espiar();
    const request = new URLRequest("/salvar");
    request.method = "post";
    request.data = new URLVariables("nome=x");
    request.requestHeaders = [{ name: "X-Teste", value: "1" }];
    await next(new URLLoader(request), Event.COMPLETE);
    const { init } = pedidos[0]!;
    expect([init.method, init.body, init.headers.get("Content-Type"), init.headers.get("X-Teste")])
      .toEqual(["POST", "nome=x", "application/x-www-form-urlencoded", "1"]);
  });

  it("contentType explícito prevalece", async () => {
    const pedidos = espiar();
    const request = new URLRequest("/salvar");
    request.method = "POST";
    request.contentType = "application/json";
    request.data = '{"a":1}';
    await next(new URLLoader(request), Event.COMPLETE);
    expect(pedidos[0]!.init.headers.get("Content-Type")).toBe("application/json");
  });

  it("dataFormat binary entrega um ArrayBuffer e conta os bytes", async () => {
    espiar(() => new Response(Uint8Array.of(1, 2, 3)));
    const loader = new URLLoader();
    loader.dataFormat = "binary";
    loader.load(new URLRequest("/b"));
    await next(loader, Event.COMPLETE);
    expect(Array.from(new Uint8Array(loader.data))).toEqual([1, 2, 3]);
    expect([loader.bytesLoaded, loader.bytesTotal]).toEqual([3, 3]);
  });

  it("falha de rede dispara IO_ERROR", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("sem rede"); });
    const erro = await next(new URLLoader(new URLRequest("/x")), IOErrorEvent.IO_ERROR);
    expect(erro.text).toBe("Error #2032: erro de stream: /x");
  });

  it("close antes do envio não faz o pedido nem dispara eventos", async () => {
    const pedidos = espiar();
    const loader = new URLLoader();
    const vistos: string[] = [];
    for (const tipo of ["open", "complete", "ioError"]) loader.addEventListener(tipo, (e) => vistos.push(e.type));
    loader.load(new URLRequest("/x"));
    loader.close();
    await tick();
    await tick();
    expect([pedidos.length, vistos]).toEqual([0, []]);
  });
});

describe("URLVariables e navigateToURL", () => {
  it("arrays viram pares repetidos", () => {
    const v = new URLVariables();
    v.cor = ["azul", "verde"];
    expect(String(v)).toBe("cor=azul&cor=verde");
  });

  it("nomes repetidos são lidos como Array, e o texto volta igual", () => {
    const v = new URLVariables("cor=azul&n=1&cor=verde&cor=rosa");
    expect([v.cor, v.n]).toEqual([["azul", "verde", "rosa"], "1"]);
    expect(String(v)).toBe("cor=azul&cor=verde&cor=rosa&n=1");
    v.decode("n=2");
    expect(v.n).toBe("2");
  });

  it("abre a janela pedida com os dados na query", () => {
    const abertos: unknown[][] = [];
    vi.stubGlobal("window", { open: (...a: unknown[]) => abertos.push(a) });
    navigateToURL(new URLRequest("/a"));
    const request = new URLRequest("/b?x=1");
    request.data = new URLVariables("y=2");
    navigateToURL(request, "_self");
    expect(abertos).toEqual([["/a", "_blank"], ["/b?x=1&y=2", "_self"]]);
  });

  it("fora do navegador não faz nada", () => {
    const abrir = vi.fn();
    vi.stubGlobal("open", abrir);
    navigateToURL(new URLRequest("/a"));
    expect(abrir).not.toHaveBeenCalled();
  });
});

describe("SharedObject: bordas", () => {
  it("recusa nomes com caracteres que o Flash proíbe", () => {
    for (const nome of ["", "a b", "a?b", "a%b", "a\\b"]) {
      expect(() => SharedObject.getLocal(nome)).toThrow("Error #2134");
    }
  });

  it("size é zero quando vazio e cresce com os dados", () => {
    const so = SharedObject.getLocal("tamanho");
    expect(so.size).toBe(0);
    so.setProperty("nome", "é");
    expect(so.size).toBe(new TextEncoder().encode('{"nome":"é"}').length);
  });

  it("conteúdo corrompido e armazenamento bloqueado começam vazios e ainda gravam", () => {
    vi.stubGlobal("document", {});
    vi.stubGlobal("localStorage", { getItem: () => "{quebrado", setItem() {}, removeItem() {} });
    expect(SharedObject.getLocal("corrompido").data).toEqual({});
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get: () => { throw new Error("bloqueado"); } });
    const so = SharedObject.getLocal("bloqueado", "/jogo");
    so.data.a = 1;
    expect(so.flush()).toBe("flushed");
    so.close();
    expect(SharedObject.getLocal("bloqueado", "/jogo").data).toEqual({ a: 1 });
  });
});
