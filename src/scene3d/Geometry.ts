import type { Context3D } from "../display3D/Context3D";
import type { IndexBuffer3D } from "../display3D/IndexBuffer3D";
import type { VertexBuffer3D } from "../display3D/VertexBuffer3D";
import { Vector3D } from "../geom/Vector3D";
import type { SubGeometry } from "./SubGeometry";

const MAX_VERTICES = 65535;
const MAX_INDICES = 0xfffff - 2; // múltiplo de 3 dentro do limite do createIndexBuffer

export interface GeometryBuffers {
  vertex: VertexBuffer3D;
  index: IndexBuffer3D;
}

/**
 * Malha de triângulos (frente = anti-horário). Os índices podem ter 32 bits: a geometria é
 * dividida sozinha em sub-malhas de até 65.535 vértices. Depois de mexer nos arrays, chame `invalidate()`.
 */
export class Geometry {
  positions = new Float32Array(0);
  normals = new Float32Array(0);
  uvs = new Float32Array(0);
  indices = new Uint32Array(0);

  private _subGeometries: SubGeometry[] | null = null;
  private _bounds: { min: Vector3D; max: Vector3D } | null = null;
  private _cache = new Map<Context3D, GeometryBuffers[]>();

  constructor(
    positions?: ArrayLike<number>,
    indices?: ArrayLike<number> | null,
    normals?: ArrayLike<number> | null,
    uvs?: ArrayLike<number> | null,
  ) {
    if (positions) this.setData(positions, indices, normals, uvs);
  }

  setData(
    positions: ArrayLike<number>,
    indices?: ArrayLike<number> | null,
    normals?: ArrayLike<number> | null,
    uvs?: ArrayLike<number> | null,
  ): void {
    if (positions.length % 3 !== 0) throw new RangeError("positions deve ter 3 números por vértice");
    const count = positions.length / 3;
    const list = indices ? Uint32Array.from(indices) : Uint32Array.from({ length: count }, (_, i) => i);
    if (list.length % 3 !== 0) throw new RangeError("indices deve ter 3 números por triângulo");
    for (const i of list) if (i >= count) throw new RangeError(`Índice ${i} fora dos ${count} vértices`);
    this.positions = Float32Array.from(positions);
    this.indices = list;
    this.uvs = uvs && uvs.length === count * 2 ? Float32Array.from(uvs) : new Float32Array(count * 2);
    if (normals && normals.length === positions.length) this.normals = Float32Array.from(normals);
    else this.computeNormals();
    this.invalidate();
  }

  get numVertices(): number { return this.positions.length / 3; }
  get numTriangles(): number { return this.indices.length / 3; }

  /** Normais suaves: média das faces ponderada pela área. */
  computeNormals(): void {
    const p = this.positions;
    const n = new Float32Array(p.length);
    for (let t = 0; t < this.indices.length; t += 3) {
      const a = this.indices[t]! * 3, b = this.indices[t + 1]! * 3, c = this.indices[t + 2]! * 3;
      const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!;
      const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      for (const i of [a, b, c]) {
        n[i]! += x;
        n[i + 1]! += y;
        n[i + 2]! += z;
      }
    }
    for (let i = 0; i < n.length; i += 3) {
      const length = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1;
      n[i]! /= length;
      n[i + 1]! /= length;
      n[i + 2]! /= length;
    }
    this.normals = n;
    this._subGeometries = null;
  }

  /** Caixa envolvente no espaço local. */
  get bounds(): { min: Vector3D; max: Vector3D } {
    if (this._bounds) return this._bounds;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.positions.length; i++) {
      const axis = i % 3;
      min[axis] = Math.min(min[axis]!, this.positions[i]!);
      max[axis] = Math.max(max[axis]!, this.positions[i]!);
    }
    if (!this.positions.length) min.fill(0), max.fill(0);
    return (this._bounds = { min: new Vector3D(min[0], min[1], min[2]), max: new Vector3D(max[0], max[1], max[2]) });
  }

  get subGeometries(): readonly SubGeometry[] {
    return (this._subGeometries ??= this._split());
  }

  /** Descarta caches e buffers de GPU depois que os arrays mudam. */
  invalidate(): void {
    this._subGeometries = null;
    this._bounds = null;
    this.dispose();
  }

  dispose(): void {
    for (const buffers of this._cache.values()) {
      for (const { vertex, index } of buffers) {
        vertex.dispose();
        index.dispose();
      }
    }
    this._cache.clear();
  }

  /** @internal */
  _buffers(context: Context3D): GeometryBuffers[] {
    let buffers = this._cache.get(context);
    if (!buffers) {
      // um contexto novo (perda e restauração) invalida os anteriores
      this._cache.clear();
      buffers = this.subGeometries.map((sub) => {
        const vertex = context.createVertexBuffer(sub.numVertices, 8);
        vertex.uploadFromVector(sub.vertexData, 0, sub.numVertices);
        const index = context.createIndexBuffer(sub.indices.length);
        index.uploadFromVector(sub.indices, 0, sub.indices.length);
        return { vertex, index };
      });
      this._cache.set(context, buffers);
    }
    return buffers;
  }

  private _split(): SubGeometry[] {
    const out: SubGeometry[] = [];
    const local = new Int32Array(this.numVertices).fill(-1);
    let used: number[] = [];
    let indices: number[] = [];

    const flush = (): void => {
      if (!indices.length) return;
      const data = new Float32Array(used.length * 8);
      used.forEach((v, i) => {
        data.set(this.positions.subarray(v * 3, v * 3 + 3), i * 8);
        data.set(this.normals.subarray(v * 3, v * 3 + 3), i * 8 + 3);
        data.set(this.uvs.subarray(v * 2, v * 2 + 2), i * 8 + 6);
        local[v] = -1;
      });
      out.push({ vertexData: data, indices: Uint16Array.from(indices), numVertices: used.length });
      used = [];
      indices = [];
    };

    const all = this.indices;
    for (let t = 0; t < all.length; t += 3) {
      let fresh = 0;
      for (let k = 0; k < 3; k++) if (local[all[t + k]!] === -1) fresh++;
      if (used.length + fresh > MAX_VERTICES || indices.length + 3 > MAX_INDICES) flush();
      for (let k = 0; k < 3; k++) {
        const v = all[t + k]!;
        if (local[v] === -1) local[v] = used.push(v) - 1;
        indices.push(local[v]!);
      }
    }
    flush();
    return out;
  }
}
