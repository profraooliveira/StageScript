import { afterEach, describe, expect, it, vi } from "vitest";
import { Event } from "../src/events/Event";
import { IOErrorEvent } from "../src/events/IOErrorEvent";
import { ProgressEvent } from "../src/events/ProgressEvent";
import { CarPaintMaterial } from "../src/scene3d/CarPaintMaterial";
import { ChromeMaterial } from "../src/scene3d/ChromeMaterial";
import { ColorMaterial } from "../src/scene3d/ColorMaterial";
import { GlassMaterial } from "../src/scene3d/GlassMaterial";
import { GLTFLoader } from "../src/scene3d/GLTFLoader";
import type { AssetLoader3D } from "../src/scene3d/AssetLoader3D";
import type { Mesh } from "../src/scene3d/Mesh";
import { OBJLoader } from "../src/scene3d/OBJLoader";
import { TextureMaterial } from "../src/scene3d/TextureMaterial";

const BIG = 70002;

/** Dois nós em hierarquia, dois materiais; o filho usa índices de 32 bits acima de 65.535. */
function scene() {
  const small = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const smallIndices = new Uint8Array([0, 1, 2, 0]); // 1 byte de folga para o alinhamento
  const big = new Float32Array(BIG * 3).map((_, i) => i % 7);
  const bigIndices = new Uint32Array(BIG).map((_, i) => i);
  const parts = [small, smallIndices, big, bigIndices];
  let offset = 0;
  const bufferViews = parts.map((p) => {
    const view = { buffer: 0, byteOffset: offset, byteLength: p.byteLength };
    offset += p.byteLength;
    return view;
  });
  const bin = new Uint8Array(offset);
  parts.forEach((p, i) => bin.set(new Uint8Array(p.buffer), bufferViews[i]!.byteOffset));
  const json: any = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ name: "carro", nodes: [0] }],
    nodes: [
      { name: "carroceria", mesh: 0, children: [1], translation: [1, 2, 3] },
      { name: "roda_dianteira_esq", mesh: 1, rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2], scale: [2, 2, 2] },
    ],
    meshes: [
      { primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] },
      { primitives: [{ attributes: { POSITION: 2 }, indices: 3, material: 1 }] },
    ],
    materials: [
      { name: "pintura", pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1], metallicFactor: 1, roughnessFactor: 0.6 } },
      { name: "vidro", alphaMode: "BLEND", pbrMetallicRoughness: { baseColorFactor: [0, 0, 1, 0.25], metallicFactor: 0 } },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, type: "VEC3", count: 3 },
      { bufferView: 1, componentType: 5121, type: "SCALAR", count: 3 },
      { bufferView: 2, componentType: 5126, type: "VEC3", count: BIG },
      { bufferView: 3, componentType: 5125, type: "SCALAR", count: BIG },
    ],
    bufferViews,
    buffers: [{ byteLength: bin.length }],
  };
  return { json, bin };
}

function glb({ json, bin }: ReturnType<typeof scene>): ArrayBuffer {
  let text = JSON.stringify(json);
  text += " ".repeat((4 - (text.length % 4)) % 4);
  const jsonBytes = new TextEncoder().encode(text);
  const binLength = Math.ceil(bin.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + jsonBytes.length + 8 + binLength);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, out.length, jsonBytes.length, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
  out.set(jsonBytes, 20);
  view.setUint32(20 + jsonBytes.length, binLength, true);
  view.setUint32(24 + jsonBytes.length, 0x004e4942, true);
  out.set(bin, 28 + jsonBytes.length);
  return out.buffer;
}

const settle = (loader: AssetLoader3D, start: () => void): Promise<Event> =>
  new Promise((resolve) => {
    loader.addEventListener(Event.COMPLETE, resolve);
    loader.addEventListener(IOErrorEvent.IO_ERROR, resolve);
    start();
  });

afterEach(() => vi.unstubAllGlobals());

describe("GLTFLoader", () => {
  it("carrega um .glb preservando nomes, hierarquia, transformações e materiais", async () => {
    const loader = new GLTFLoader();
    const event = await settle(loader, () => loader.loadBytes(glb(scene())));
    expect(event.type).toBe(Event.COMPLETE);
    const root = loader.content!;
    const body = root.getChildByName("carroceria") as Mesh;
    expect(root.name).toBe("carro");
    expect([body.x, body.y, body.z]).toEqual([1, 2, 3]);
    const wheel = body.getChildByName("roda_dianteira_esq") as Mesh;
    expect(wheel.scaleX).toBeCloseTo(2);
    expect(wheel.rotationY).toBeCloseTo(90);
    expect(body.material).toBeInstanceOf(CarPaintMaterial);
    expect(body.material.color).toBe(0xff0000);
    expect(wheel.material).toBeInstanceOf(GlassMaterial);
    expect(wheel.material.alpha).toBe(0.25);
    expect(wheel.material.name).toBe("vidro");
    expect(wheel.geometry.numVertices).toBe(BIG);
    expect(wheel.geometry.subGeometries).toHaveLength(2);
    expect([...body.geometry.normals.slice(0, 3)]).toEqual([0, 0, 1]);
  });

  it("carrega .gltf com buffer externo e data URI, com PROGRESS", async () => {
    const { json, bin } = scene();
    json.materials[0].pbrMetallicRoughness.roughnessFactor = 0.1;
    json.buffers = [{ uri: "carro.bin", byteLength: bin.length }];
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return new Response(url.endsWith(".bin") ? bin : JSON.stringify(json));
    });
    const loader = new GLTFLoader();
    let progress = 0;
    loader.addEventListener(ProgressEvent.PROGRESS, (e: ProgressEvent) => (progress = e.bytesLoaded));
    await settle(loader, () => loader.load("modelos/carro.gltf"));
    expect(urls).toEqual(["modelos/carro.gltf", "modelos/carro.bin"]);
    expect(progress).toBeGreaterThan(bin.length);
    expect((loader.content!.findChild("carroceria") as Mesh).material).toBeInstanceOf(ChromeMaterial);

    json.buffers[0].uri = `data:application/octet-stream;base64,${Buffer.from(bin).toString("base64")}`;
    await settle(loader, () => loader.loadBytes(JSON.stringify(json)));
    expect(loader.content!.findChild("roda_dianteira_esq")).not.toBeNull();
  });

  it("decodifica textura, redimensiona para potência de 2 e ignora animações", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = scene();
    file.json.animations = [{}];
    file.json.images = [{ uri: "data:image/png;base64,AAAA" }];
    file.json.textures = [{ source: 0 }];
    file.json.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 };
    const loader = new GLTFLoader();
    loader.imageDecoder = async () => ({ width: 3, height: 5, pixels: new Uint8Array(60) });
    await settle(loader, () => loader.loadBytes(glb(file)));
    const material = (loader.content!.findChild("carroceria") as Mesh).material as TextureMaterial;
    expect(material).toBeInstanceOf(TextureMaterial);
    expect([material.texture.width, material.texture.height]).toEqual([4, 4]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("animations"));
    warn.mockRestore();
  });

  it("erros viram IO_ERROR", async () => {
    const loader = new GLTFLoader();
    const file = scene();
    file.json.extensionsRequired = ["KHR_draco_mesh_compression"];
    const event = (await settle(loader, () => loader.loadBytes(glb(file)))) as IOErrorEvent;
    expect(event.type).toBe(IOErrorEvent.IO_ERROR);
    expect(event.text).toContain("draco");
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    expect((await settle(loader, () => loader.load("nada.glb"))).type).toBe(IOErrorEvent.IO_ERROR);
    expect(loader.content).toBeNull();
  });
});

describe("OBJLoader", () => {
  it("lê objetos, polígonos e MTL", async () => {
    vi.stubGlobal("fetch", async () => new Response("newmtl azul\nKd 0 0 1\nd 0.5\n"));
    const loader = new OBJLoader();
    const obj = "mtllib a.mtl\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\no capo\nusemtl azul\nf 1 2 3 4\no porta\nf -4 -3 -2\n";
    await settle(loader, () => loader.loadBytes(obj));
    const hood = loader.content!.getChildByName("capo") as Mesh;
    expect(hood.geometry.numTriangles).toBe(2);
    expect(hood.material).toBeInstanceOf(ColorMaterial);
    expect([hood.material.color, hood.material.alpha]).toEqual([0x0000ff, 0.5]);
    expect((loader.content!.getChildByName("porta") as Mesh).geometry.numTriangles).toBe(1);
  });
});
