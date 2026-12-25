import type { TextureSource } from "../display3D/textures/TextureBase";
import { Matrix3D } from "../geom/Matrix3D";
import { Orientation3D } from "../geom/Orientation3D";
import { Vector3D } from "../geom/Vector3D";
import { AssetLoader3D, type ResourceReader } from "./AssetLoader3D";
import { CarPaintMaterial } from "./CarPaintMaterial";
import { ChromeMaterial } from "./ChromeMaterial";
import { linearToColor } from "./color";
import { ColorMaterial } from "./ColorMaterial";
import { decodeDataUri } from "./fetchResource";
import { Geometry } from "./Geometry";
import { GlassMaterial } from "./GlassMaterial";
import type { Material } from "./Material";
import { Mesh } from "./Mesh";
import { Object3D } from "./Object3D";
import { readAccessor } from "./readAccessor";
import { readGLB } from "./readGLB";
import { TextureMaterial } from "./TextureMaterial";
import { toPowerOfTwo } from "./textureSource";
import { warnOnce } from "./warnOnce";

/** Triângulos soltos a partir de strip (modo 5) ou fan (modo 6). */
function toTriangles(indices: number[], mode: number): number[] {
  if (mode === 4) return indices;
  const out: number[] = [];
  for (let i = 0; i + 2 < indices.length; i++) {
    if (mode === 6) out.push(indices[0]!, indices[i + 1]!, indices[i + 2]!);
    else out.push(indices[i]!, indices[i + 1 + (i % 2)]!, indices[i + 2 - (i % 2)]!);
  }
  return out;
}

function material(definition: any, texture: TextureSource | null, repeat: boolean): Material {
  const pbr = definition?.pbrMetallicRoughness;
  const factor: number[] = pbr?.baseColorFactor ?? [1, 1, 1, 1];
  const color = linearToColor(factor[0]!, factor[1]!, factor[2]!);
  const metallic: number = pbr ? (pbr.metallicFactor ?? 1) : 0;
  const roughness: number = pbr?.roughnessFactor ?? 1;
  const blend = definition?.alphaMode === "BLEND";
  const metal = metallic >= 0.6 && !pbr?.metallicRoughnessTexture;

  let out: Material;
  if (texture) {
    const textured = new TextureMaterial(texture, color);
    textured.repeat = repeat;
    if (definition.alphaMode === "MASK") textured.alphaThreshold = definition.alphaCutoff ?? 0.5;
    if (blend) {
      textured.alphaBlending = true;
      textured.alpha = factor[3]!;
    }
    out = textured;
  } else if (blend) {
    out = new GlassMaterial(color, factor[3]);
  } else if (metal && roughness <= 0.25) {
    out = new ChromeMaterial(color);
  } else if (metal) {
    out = new CarPaintMaterial(color, true);
  } else {
    out = new ColorMaterial(color);
  }
  if (!(out instanceof ChromeMaterial || out instanceof CarPaintMaterial || out instanceof GlassMaterial)) {
    out.specular = 0.05 + 0.6 * (1 - roughness);
    out.gloss = 2 + 200 * (1 - roughness) ** 2;
  }
  out.name = definition?.name ?? "";
  out.doubleSided = definition?.doubleSided ?? false;
  return out;
}

/**
 * glTF 2.0 (`.gltf` com buffers externos ou data URI, e `.glb`): hierarquia e nomes dos nós,
 * malhas de triângulos estáticas e materiais PBR traduzidos para os materiais de `scene3d`.
 * Animações, skinning, morph targets, câmeras e extensões são ignorados.
 */
export class GLTFLoader extends AssetLoader3D {
  /** @internal */
  override async _parse(bytes: Uint8Array, read: ResourceReader): Promise<Object3D> {
    const { json: text, bin } = readGLB(bytes);
    const json = JSON.parse(text);
    if (!String(json.asset?.version).startsWith("2")) throw new Error("apenas glTF 2.0 é suportado");
    if (json.extensionsRequired?.length) {
      throw new Error(`extensões obrigatórias não suportadas: ${json.extensionsRequired.join(", ")}`);
    }
    for (const key of ["animations", "skins", "cameras", "extensionsUsed"]) {
      if (json[key]?.length) warnOnce(`glTF: "${key}" é ignorado`);
    }

    const resolve = (uri: string): Promise<Uint8Array> =>
      uri.startsWith("data:") ? Promise.resolve(decodeDataUri(uri)) : read(uri);
    const buffers: Uint8Array[] = [];
    for (const buffer of json.buffers ?? []) {
      const data = buffer.uri ? await resolve(buffer.uri) : bin;
      if (!data || data.length < buffer.byteLength) throw new Error("buffer ausente ou truncado");
      buffers.push(data);
    }

    const materials = await this._materials(json, buffers, resolve);
    const fallback = new ColorMaterial(0xcccccc);
    const geometries = new Map<any, Geometry>();

    const geometry = (primitive: any): Geometry => {
      let out = geometries.get(primitive);
      if (out) return out;
      const { attributes } = primitive;
      if (attributes?.POSITION === undefined) throw new Error("primitiva sem POSITION");
      if (primitive.targets) warnOnce("glTF: morph targets são ignorados");
      const data = (index: number | undefined) => (index === undefined ? null : readAccessor(json, buffers, index));
      const positions = data(attributes.POSITION)!;
      const raw = data(primitive.indices) ?? Array.from({ length: positions.length / 3 }, (_, i) => i);
      out = new Geometry(positions, toTriangles(raw, primitive.mode ?? 4), data(attributes.NORMAL), data(attributes.TEXCOORD_0));
      geometries.set(primitive, out);
      return out;
    };

    const visited = new Set<number>();
    const node = (index: number): Object3D => {
      const definition = json.nodes?.[index];
      if (!definition || visited.has(index)) throw new Error(`hierarquia de nós inválida (nó ${index})`);
      visited.add(index);
      const mesh = json.meshes?.[definition.mesh];
      const primitives = (mesh?.primitives ?? []).filter((p: any) => {
        const mode = p.mode ?? 4;
        if (mode < 4) warnOnce("glTF: apenas malhas de triângulos são suportadas");
        return mode >= 4;
      });
      const build = (p: any): Mesh => new Mesh(geometry(p), materials[p.material] ?? fallback);
      let out: Object3D;
      if (primitives.length === 1) out = build(primitives[0]);
      else {
        out = new Object3D();
        primitives.forEach((p: any, i: number) => {
          out.addChild(build(p)).name = `${mesh.name ?? definition.name ?? "mesh"}_${i}`;
        });
      }
      out.name = definition.name ?? mesh?.name ?? `node_${index}`;
      this._place(out, definition);
      for (const child of definition.children ?? []) out.addChild(node(child));
      return out;
    };

    const scene = json.scenes?.[json.scene ?? 0];
    const children = new Set((json.nodes ?? []).flatMap((n: any) => n.children ?? []));
    const roots: number[] = scene?.nodes ?? (json.nodes ?? []).map((_: unknown, i: number) => i).filter((i: number) => !children.has(i));
    const root = new Object3D();
    root.name = scene?.name ?? "";
    for (const index of roots) root.addChild(node(index));
    return root;
  }

  private _place(object: Object3D, definition: any): void {
    if (definition.matrix) {
      object.transform = new Matrix3D(definition.matrix);
      return;
    }
    const { translation: t, rotation: r, scale: s } = definition;
    if (!t && !r && !s) return;
    if (!r) {
      [object.x, object.y, object.z] = t ?? [0, 0, 0];
      [object.scaleX, object.scaleY, object.scaleZ] = s ?? [1, 1, 1];
      return;
    }
    const matrix = new Matrix3D();
    const [sx, sy, sz] = (s ?? [1, 1, 1]).map((v: number) => v || 1e-6);
    matrix.recompose(
      [new Vector3D(...((t ?? [0, 0, 0]) as number[])), new Vector3D(...(r as number[])), new Vector3D(sx, sy, sz)],
      Orientation3D.QUATERNION,
    );
    object.transform = matrix;
  }

  private async _materials(
    json: any,
    buffers: Uint8Array[],
    resolve: (uri: string) => Promise<Uint8Array>,
  ): Promise<Material[]> {
    const images = new Map<number, TextureSource | null>();
    const image = async (index: number): Promise<TextureSource | null> => {
      if (images.has(index)) return images.get(index)!;
      let source: TextureSource | null = null;
      try {
        const definition = json.images[index];
        let data: Uint8Array;
        if (definition.uri) data = await resolve(definition.uri);
        else {
          const view = json.bufferViews[definition.bufferView];
          const offset = view.byteOffset ?? 0;
          data = buffers[view.buffer]!.slice(offset, offset + view.byteLength);
        }
        const mime = definition.mimeType ?? (/\.jpe?g($|\?)|^data:image\/jpeg/i.test(definition.uri ?? "") ? "image/jpeg" : "image/png");
        source = toPowerOfTwo(await this.imageDecoder(data, mime));
      } catch (error) {
        warnOnce(`glTF: textura ignorada (${(error as Error).message})`);
      }
      images.set(index, source);
      return source;
    };

    const out: Material[] = [];
    for (const definition of json.materials ?? []) {
      const texture = json.textures?.[definition.pbrMetallicRoughness?.baseColorTexture?.index];
      const source = texture?.source !== undefined ? await image(texture.source) : null;
      const clamp = json.samplers?.[texture?.sampler]?.wrapS === 33071;
      out.push(material(definition, source, !clamp));
    }
    return out;
  }
}
