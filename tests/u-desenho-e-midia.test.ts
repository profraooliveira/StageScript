import { afterEach, describe, expect, it, vi } from "vitest";
import { Graphics } from "../src/display/Graphics";
import { VideoSource } from "../src/display/timeline/VideoSource";
import { Matrix } from "../src/geom/Matrix";
import { resizeSource } from "../src/scene3d/textureSource";
import { fakeContext } from "./b-fakes";

afterEach(() => vi.unstubAllGlobals());

const desenhar = (g: Graphics) => {
  const falso = fakeContext();
  g._render(falso.ctx);
  return falso;
};
const pontos = (f: ReturnType<typeof fakeContext>) => [...f.of("moveTo"), ...f.of("lineTo")];

describe("Graphics: caminhos, triângulos e cópia", () => {
  it("drawTriangles descarta as faces do sentido escolhido e aceita índices", () => {
    const vertices = [0, 0, 10, 0, 0, 10];
    for (const [culling, desenha] of [["none", true], ["positive", false], ["negative", true]] as const) {
      const g = new Graphics();
      g.beginFill(0);
      g.drawTriangles(vertices, null, null, culling);
      expect([culling, pontos(desenhar(g)).length > 0]).toEqual([culling, desenha]);
    }
    const g = new Graphics();
    g.beginFill(0);
    g.drawTriangles([0, 0, 10, 0, 0, 10, 10, 10], [1, 3, 2]);
    expect(desenhar(g).of("moveTo")).toContainEqual([10, 0]);
  });

  it("drawPath interpreta os códigos de comando, pulando o par extra dos comandos largos", () => {
    const g = new Graphics();
    g.beginFill(0);
    g.drawPath([4, 2, 3, 5, 6, 0], [9, 9, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    const f = desenhar(g);
    expect(f.of("moveTo")[0]).toEqual([1, 2]);
    expect(f.of("lineTo").slice(0, 2)).toEqual([[3, 4], [10, 11]]);
    expect(f.of("quadraticCurveTo")).toEqual([[5, 6, 7, 8]]);
    expect(f.of("bezierCurveTo")).toEqual([[12, 13, 14, 15, 16, 17]]);
  });

  it("copyFrom copia o desenho sem compartilhar o que for desenhado depois", () => {
    const a = new Graphics();
    a.beginFill(0);
    a.drawRect(0, 0, 4, 4);
    const b = new Graphics();
    b.copyFrom(a);
    const antes = pontos(desenhar(b)).length;
    a.lineTo(99, 99);
    expect(antes).toBeGreaterThan(0);
    expect(pontos(desenhar(b))).toHaveLength(antes);
  });

  it("lineStyle sem espessura desliga o traço e lineGradientStyle sem traço não faz nada", () => {
    const g = new Graphics();
    g.lineGradientStyle("linear", [0, 1], [1, 1], [0, 255]);
    g.lineStyle(NaN);
    g.moveTo(0, 0);
    g.lineTo(5, 5);
    expect(desenhar(g).of("stroke")).toEqual([]);
  });

  it("traço em gradiente com spread repete as paradas; matriz degenerada não preenche", () => {
    const traco = new Graphics();
    traco.lineStyle(2);
    traco.lineGradientStyle("linear", [0, 0xffffff], [1, 1], [0, 255], null, "reflect");
    traco.lineTo(5, 5);
    const f = desenhar(traco);
    expect(f.of("addColorStop").length).toBeGreaterThan(2);
    expect(f.of("stroke")).toHaveLength(1);

    const nulo = new Graphics();
    nulo.beginGradientFill("linear", [0, 1], [1, 1], [0, 255], new Matrix(0, 0, 0, 0));
    nulo.drawRect(0, 0, 5, 5);
    expect(desenhar(nulo).of("fill")).toEqual([]);
  });
});

describe("VideoSource: duração desconhecida e quadro apresentado", () => {
  it("webm sem duração é buscado até o fim e volta ao começo", async () => {
    const ouvintes: Record<string, (e: unknown) => void> = {};
    const buscas: number[] = [];
    const v: any = {
      readyState: 4, duration: Infinity, muted: false, paused: true, error: null,
      addEventListener: (t: string, f: any) => (ouvintes[t] = f),
      removeEventListener() {},
      set currentTime(t: number) { buscas.push(t); },
      get currentTime() { return 0; },
    };
    const fonte = new VideoSource(v, { frameRate: 10 });
    v.duration = 3;
    ouvintes.durationchange!({ type: "durationchange" });
    await fonte.ready;
    expect([buscas, fonte.totalFrames]).toEqual([[1e101, 0], 30]);
  });

  it("enquanto toca, currentTime é o do quadro apresentado; pausado, o do elemento", async () => {
    let quadro: ((agora: number, meta: { mediaTime: number }) => void) | undefined;
    const v: any = {
      readyState: 4, duration: 2, muted: false, paused: false, currentTime: 0.9, videoWidth: 8, videoHeight: 6,
      addEventListener() {}, removeEventListener() {}, pause() { v.paused = true; },
      requestVideoFrameCallback: (f: any) => (quadro = f),
    };
    const fonte = new VideoSource(v);
    await fonte.ready;
    quadro!(0, { mediaTime: 1.25 });
    expect(fonte.currentTime).toBe(1.25);
    fonte.seek(0.5);
    expect(fonte.currentTime).toBe(0.5);
    const desenhos: unknown[][] = [];
    fonte.draw({ drawImage: (...a: unknown[]) => desenhos.push(a) } as any);
    expect(desenhos).toEqual([[v, 0, 0, 8, 6]]);
  });
});

describe("redimensionar textura com canvas", () => {
  it("sem pixels e sem documento é erro; no navegador desenha no tamanho pedido", () => {
    const fonte = { width: 3, height: 3, _source: {} };
    expect(() => resizeSource(fonte, 4, 4)).toThrow("exige um navegador");
    const desenhos: unknown[][] = [];
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ drawImage: (...a: unknown[]) => desenhos.push(a) }) }) });
    const r = resizeSource(fonte, 4, 2);
    expect([r.width, r.height]).toEqual([4, 2]);
    expect(desenhos).toEqual([[fonte._source, 0, 0, 4, 2]]);
  });
});
