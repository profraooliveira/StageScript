import type { Matrix3D } from "../geom/Matrix3D";
import { Vector3D } from "../geom/Vector3D";
import { Mesh } from "./Mesh";
import type { Object3D } from "./Object3D";
import type { PickResult } from "./PickResult";

/** Teste das três "fatias": o raio cruza a caixa antes de `limit`? */
function hitsBox(o: number[], d: number[], min: number[], max: number[], limit: number): boolean {
  let near = 0;
  let far = limit;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]!) < 1e-12) {
      if (o[i]! < min[i]! - 1e-9 || o[i]! > max[i]! + 1e-9) return false;
      continue;
    }
    let a = (min[i]! - o[i]!) / d[i]!;
    let b = (max[i]! - o[i]!) / d[i]!;
    if (a > b) [a, b] = [b, a];
    near = Math.max(near, a);
    far = Math.min(far, b);
    if (near > far + 1e-9) return false;
  }
  return true;
}

/** Möller–Trumbore (dois lados): menor `t` positivo entre os triângulos, ou `limit`. */
function hitTriangles(mesh: Mesh, o: number[], d: number[], limit: number): number {
  const { positions: p, indices } = mesh.geometry;
  const [ox, oy, oz] = o as [number, number, number];
  const [dx, dy, dz] = d as [number, number, number];
  let best = limit;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3;
    const e1x = p[b]! - p[a]!, e1y = p[b + 1]! - p[a + 1]!, e1z = p[b + 2]! - p[a + 2]!;
    const e2x = p[c]! - p[a]!, e2y = p[c + 1]! - p[a + 1]!, e2z = p[c + 2]! - p[a + 2]!;
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) continue;
    const tx = ox - p[a]!, ty = oy - p[a + 1]!, tz = oz - p[a + 2]!;
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (t > 1e-6 && t < best) best = t;
  }
  return best;
}

export class Raycaster {
  /** Malha visível mais próxima atingida pelo raio (caixa envolvente e depois triângulos). */
  static cast(root: Object3D, origin: Vector3D, direction: Vector3D): PickResult | null {
    let best: Mesh | null = null;
    let distance = Infinity;
    const walk = (node: Object3D, parent: Matrix3D | null): void => {
      if (!node.visible) return;
      const model = node.transform;
      if (parent) model.append(parent);
      for (const child of node._children) walk(child, model);
      if (!(node instanceof Mesh) || !node.mouseEnabled) return;
      const inverse = model.clone();
      if (!inverse.invert()) return;
      // direção sem normalizar: `t` continua medido no mundo
      const lo = inverse.transformVector(origin);
      const ld = inverse.deltaTransformVector(direction);
      const o = [lo.x, lo.y, lo.z];
      const d = [ld.x, ld.y, ld.z];
      const { min, max } = node.geometry.bounds;
      if (!hitsBox(o, d, [min.x, min.y, min.z], [max.x, max.y, max.z], distance)) return;
      const t = hitTriangles(node, o, d, distance);
      if (t < distance) {
        distance = t;
        best = node;
      }
    };
    walk(root, null);
    if (!best) return null;
    const position = new Vector3D(
      origin.x + direction.x * distance,
      origin.y + direction.y * distance,
      origin.z + direction.z * distance,
    );
    return { mesh: best, distance, position };
  }
}
