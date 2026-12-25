import type { TextureSource } from "../display3D/textures/TextureBase";
import { AssetLoader3D, type ResourceReader } from "./AssetLoader3D";
import { ColorMaterial } from "./ColorMaterial";
import { Geometry } from "./Geometry";
import type { Material } from "./Material";
import { Mesh } from "./Mesh";
import { Object3D } from "./Object3D";
import { TextureMaterial } from "./TextureMaterial";
import { toPowerOfTwo } from "./textureSource";
import { warnOnce } from "./warnOnce";

interface Part {
  object: string;
  material: string;
  /** referências "v/vt/vn" de cada canto, já trianguladas */
  corners: string[];
}

const byteColor = (values: number[]): number =>
  values.slice(0, 3).reduce((out, v) => (out << 8) | Math.round(Math.max(0, Math.min(1, v)) * 255), 0);

/** OBJ com MTL: cada grupo/objeto (`o`, `g`) e material vira uma `Mesh` nomeada. */
export class OBJLoader extends AssetLoader3D {
  /** @internal */
  override async _parse(bytes: Uint8Array, read: ResourceReader): Promise<Object3D> {
    const v: number[] = [];
    const vt: number[] = [];
    const vn: number[] = [];
    const parts: Part[] = [];
    const libraries: string[] = [];
    let object = "";
    let material = "";
    let part: Part | null = null;

    for (const line of new TextDecoder().decode(bytes).split(/\r?\n/)) {
      const [key, ...args] = line.trim().split(/\s+/);
      if (key === "v") v.push(Number(args[0]), Number(args[1]), Number(args[2]));
      else if (key === "vn") vn.push(Number(args[0]), Number(args[1]), Number(args[2]));
      else if (key === "vt") vt.push(Number(args[0]), 1 - Number(args[1] ?? 0));
      else if (key === "o" || key === "g") (object = args.join(" ")), (part = null);
      else if (key === "usemtl") (material = args.join(" ")), (part = null);
      else if (key === "mtllib") libraries.push(args.join(" "));
      else if (key === "f") {
        if (!part) parts.push((part = { object, material, corners: [] }));
        // índices negativos contam do fim
        const corners = args.map((corner) => {
          const [a, b, c] = corner.split("/");
          const at = (text: string | undefined, size: number): number =>
            !text ? -1 : Number(text) < 0 ? size + Number(text) : Number(text) - 1;
          return `${at(a, v.length / 3)}/${at(b, vt.length / 2)}/${at(c, vn.length / 3)}`;
        });
        for (let i = 1; i + 1 < corners.length; i++) part.corners.push(corners[0]!, corners[i]!, corners[i + 1]!);
      }
    }
    if (!parts.length) throw new Error("OBJ sem faces");

    const materials = new Map<string, Material>();
    for (const library of libraries) {
      try {
        await this._library(library, read, materials);
      } catch (error) {
        warnOnce(`OBJ: material ignorado (${(error as Error).message})`);
      }
    }

    const fallback = new ColorMaterial(0xcccccc);
    const root = new Object3D();
    for (const { object: name, material: id, corners } of parts) {
      const ids = new Map<string, number>();
      const positions: number[] = [];
      const uvs: number[] = [];
      const normals: number[] = [];
      let hasNormals = true;
      const indices = corners.map((corner) => {
        let index = ids.get(corner);
        if (index !== undefined) return index;
        const [a, b, c] = corner.split("/").map(Number) as [number, number, number];
        if (!(a >= 0 && a * 3 < v.length)) throw new Error("face com vértice inexistente");
        index = ids.size;
        ids.set(corner, index);
        positions.push(v[a * 3]!, v[a * 3 + 1]!, v[a * 3 + 2]!);
        uvs.push(vt[b * 2] ?? 0, vt[b * 2 + 1] ?? 0);
        if (c < 0) hasNormals = false;
        normals.push(vn[c * 3] ?? 0, vn[c * 3 + 1] ?? 0, vn[c * 3 + 2] ?? 0);
        return index;
      });
      const mesh = new Mesh(new Geometry(positions, indices, hasNormals ? normals : null, uvs), materials.get(id) ?? fallback);
      mesh.name = name || id || `mesh_${root.numChildren}`;
      root.addChild(mesh);
    }
    return root;
  }

  private async _library(uri: string, read: ResourceReader, out: Map<string, Material>): Promise<void> {
    interface Entry { color: number; alpha: number; gloss: number; specular: number; map?: string }
    const entries = new Map<string, Entry>();
    let entry: Entry | undefined;
    for (const line of new TextDecoder().decode(await read(uri)).split(/\r?\n/)) {
      const [key, ...args] = line.trim().split(/\s+/);
      if (key === "newmtl") entries.set(args.join(" "), (entry = { color: 0xcccccc, alpha: 1, gloss: 32, specular: 0.3 }));
      else if (!entry) continue;
      else if (key === "Kd") entry.color = byteColor(args.map(Number));
      else if (key === "d") entry.alpha = Number(args[0]);
      else if (key === "Tr") entry.alpha = 1 - Number(args[0]);
      else if (key === "Ns") entry.gloss = Number(args[0]);
      else if (key === "Ks") entry.specular = Math.max(...args.map(Number));
      else if (key === "map_Kd") entry.map = args[args.length - 1];
    }
    for (const [name, { color, alpha, gloss, specular, map }] of entries) {
      let texture: TextureSource | null = null;
      if (map) {
        try {
          const mime = /\.jpe?g$/i.test(map) ? "image/jpeg" : "image/png";
          texture = toPowerOfTwo(await this.imageDecoder(await read(map), mime));
        } catch (error) {
          warnOnce(`OBJ: textura ignorada (${(error as Error).message})`);
        }
      }
      // com map_Kd o Kd costuma vir apagado: a textura define a cor
      const material = texture ? new TextureMaterial(texture) : new ColorMaterial(color);
      material.name = name;
      material.alpha = alpha;
      material.gloss = gloss;
      material.specular = specular;
      out.set(name, material);
    }
  }
}
