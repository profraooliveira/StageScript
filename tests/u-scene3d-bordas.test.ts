import { afterEach, describe, expect, it, vi } from "vitest";
import { EventDispatcher } from "../src/events/EventDispatcher";
import { MouseEvent } from "../src/events/MouseEvent";
import { Camera3D } from "../src/scene3d/Camera3D";
import { decodeImage } from "../src/scene3d/decodeImage";
import { OrbitController } from "../src/scene3d/OrbitController";
import { readAccessor } from "../src/scene3d/readAccessor";
import { readGLB } from "../src/scene3d/readGLB";

afterEach(() => vi.unstubAllGlobals());

describe("OrbitController: entrada do mouse", () => {
  const montar = () => {
    const orbita = new OrbitController(new Camera3D());
    const palco = new EventDispatcher();
    orbita.attach(palco);
    const mouse = (tipo: string, x = 0, y = 0, apertado = true, delta = 0) => {
      const e = new MouseEvent(tipo, true, false, x, y, null, false, false, false, apertado, delta);
      Object.defineProperties(e, { stageX: { value: x }, stageY: { value: y } });
      palco.dispatchEvent(e);
    };
    return { orbita, mouse };
  };

  it("arrastar gira na proporção de rotateSpeed", () => {
    const { orbita, mouse } = montar();
    mouse(MouseEvent.MOUSE_DOWN, 100, 100);
    mouse(MouseEvent.MOUSE_MOVE, 110, 120);
    expect(orbita.panAngle).toBeCloseTo(-4, 10);
    expect(orbita.tiltAngle).toBeCloseTo(8, 10);
  });

  it("mover sem arrastar, depois de soltar ou com o botão já solto não gira", () => {
    const { orbita, mouse } = montar();
    mouse(MouseEvent.MOUSE_MOVE, 50, 50);
    mouse(MouseEvent.MOUSE_DOWN);
    mouse(MouseEvent.MOUSE_UP);
    mouse(MouseEvent.MOUSE_MOVE, 50, 50);
    mouse(MouseEvent.MOUSE_DOWN);
    mouse(MouseEvent.MOUSE_MOVE, 50, 50, false);
    mouse(MouseEvent.MOUSE_MOVE, 90, 90);
    expect([orbita.panAngle, orbita.tiltAngle]).toEqual([0, 0]);
  });

  it("a roda aproxima e afasta; desabilitado, nada muda", () => {
    const { orbita, mouse } = montar();
    mouse(MouseEvent.MOUSE_WHEEL, 0, 0, false, 3);
    expect(orbita.distance).toBeCloseTo(9, 10);
    mouse(MouseEvent.MOUSE_WHEEL, 0, 0, false, -3);
    expect(orbita.distance).toBeCloseTo(9.9, 10);
    mouse(MouseEvent.MOUSE_WHEEL);
    orbita.enabled = false;
    mouse(MouseEvent.MOUSE_WHEEL, 0, 0, false, 3);
    mouse(MouseEvent.MOUSE_DOWN);
    mouse(MouseEvent.MOUSE_MOVE, 50, 50);
    expect(orbita.distance).toBeCloseTo(9.9, 10);
    expect(orbita.panAngle).toBe(0);
  });

  it("detach solta os ouvintes", () => {
    const { orbita, mouse } = montar();
    orbita.detach();
    orbita.detach();
    mouse(MouseEvent.MOUSE_WHEEL, 0, 0, false, 3);
    expect(orbita.distance).toBe(10);
  });
});

describe("readAccessor: formatos e arquivos inválidos", () => {
  const bytes = (...n: number[]) => Uint8Array.from(n);
  const gltf = (accessor: object, views: object[] = [{ buffer: 0 }]) => ({ accessors: [accessor], bufferViews: views });

  it("inteiros normalizados viram -1..1 e não passam de -1", () => {
    const json = gltf({ type: "VEC2", componentType: 5120, count: 2, bufferView: 0, normalized: true });
    expect(readAccessor(json, [bytes(127, 0, 0x80, 0x81)], 0)).toEqual([1, 0, -1, -1]);
  });

  it("respeita o stride entre elementos", () => {
    const json = gltf({ type: "SCALAR", componentType: 5121, count: 3, bufferView: 0 }, [{ buffer: 0, byteStride: 2 }]);
    expect(readAccessor(json, [bytes(1, 0, 2, 0, 3)], 0)).toEqual([1, 2, 3]);
  });

  it("sparse substitui só os elementos apontados", () => {
    const json = gltf(
      { type: "SCALAR", componentType: 5121, count: 4, sparse: { count: 1, indices: { bufferView: 0, componentType: 5121 }, values: { bufferView: 0, byteOffset: 1 } } },
    );
    expect(readAccessor(json, [bytes(2, 9)], 0)).toEqual([0, 0, 9, 0]);
  });

  it("sparse com índice além de count é erro, e não um array maior que o declarado", () => {
    const json = gltf(
      { type: "SCALAR", componentType: 5121, count: 2, sparse: { count: 1, indices: { bufferView: 0, componentType: 5121 }, values: { bufferView: 0, byteOffset: 1 } } },
    );
    expect(() => readAccessor(json, [bytes(5, 9)], 0)).toThrow("índice sparse");
  });

  it.each([
    ["accessor ausente", { accessors: [] }, "não existe"],
    ["tipo desconhecido", gltf({ type: "VEC9", componentType: 5121, count: 1 }), "tipo desconhecido"],
    ["componente desconhecido", gltf({ type: "SCALAR", componentType: 1, count: 1 }), "tipo desconhecido"],
    ["bufferView ausente", gltf({ type: "SCALAR", componentType: 5121, count: 1, bufferView: 7 }), "bufferView 7 inválido"],
    ["além do buffer", gltf({ type: "SCALAR", componentType: 5126, count: 2, bufferView: 0 }), "ultrapassa o buffer"],
  ])("%s é erro com mensagem", (_nome, json, mensagem) => {
    expect(() => readAccessor(json, [bytes(0, 0, 0, 0)], 0)).toThrow(mensagem);
  });
});

describe("readGLB: cabeçalho e blocos", () => {
  const glb = (versao: number, blocos: Array<[number, number, number[]]>) => {
    const corpo = blocos.flatMap(([tipo, tamanho, dados]) => {
      const cab = new DataView(new ArrayBuffer(8));
      cab.setUint32(0, tamanho, true);
      cab.setUint32(4, tipo, true);
      return [...new Uint8Array(cab.buffer), ...dados];
    });
    const out = new Uint8Array(12 + corpo.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, 0x46546c67, true);
    v.setUint32(4, versao, true);
    v.setUint32(8, out.length, true);
    out.set(corpo, 12);
    return out;
  };

  it("recusa outra versão, bloco truncado e arquivo sem JSON", () => {
    expect(() => readGLB(glb(1, []))).toThrow("glTF 2.0");
    expect(() => readGLB(glb(2, [[0x4e4f534a, 100, [123, 125]]]))).toThrow("GLB truncado");
    expect(() => readGLB(glb(2, [[0x004e4942, 2, [1, 2]]]))).toThrow("sem bloco JSON");
  });

  it("separa JSON e binário; texto puro passa como JSON", () => {
    const r = readGLB(glb(2, [[0x4e4f534a, 2, [123, 125]], [0x004e4942, 2, [1, 2]]]));
    expect([r.json, Array.from(r.bin!)]).toEqual(["{}", [1, 2]]);
    expect(readGLB(new TextEncoder().encode("{}"))).toEqual({ json: "{}", bin: null });
  });

  it("com dois blocos binários vale o primeiro", () => {
    const r = readGLB(glb(2, [[0x4e4f534a, 2, [123, 125]], [0x004e4942, 2, [1, 2]], [0x004e4942, 2, [9, 9]]]));
    expect(Array.from(r.bin!)).toEqual([1, 2]);
  });
});

describe("decodeImage", () => {
  it("fora do navegador explica que precisa de um", async () => {
    await expect(decodeImage(new Uint8Array(1), "image/png")).rejects.toThrow("exige um navegador");
  });

  it("desenha num canvas com lados em potência de 2 e libera o bitmap", async () => {
    const chamadas: unknown[] = [];
    const bitmap = { width: 100, height: 60, close: () => chamadas.push("close") };
    vi.stubGlobal("createImageBitmap", async (b: Blob) => (chamadas.push(b.type), bitmap));
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ drawImage: (...a: unknown[]) => chamadas.push(a.slice(1)) }) }) });
    const r = await decodeImage(new Uint8Array(1), "image/jpeg");
    expect([r.width, r.height]).toEqual([128, 64]);
    expect(chamadas).toEqual(["image/jpeg", [0, 0, 128, 64], "close"]);
  });
});
