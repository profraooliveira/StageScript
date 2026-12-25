import { Matrix3D } from "./Matrix3D";
import { Vector3D } from "./Vector3D";

export class Utils3D {
  /** x, y, z divididos por w; o w da perspectiva fica em `.w`. */
  static projectVector(m: Matrix3D, v: Vector3D): Vector3D {
    const r = m.transformVector(v);
    r.project();
    return r;
  }

  /** verts: x,y,z…; projectedVerts recebe x,y…; o 3º valor de cada trio de uvts recebe 1/w. */
  static projectVectors(m: Matrix3D, verts: ArrayLike<number>, projectedVerts: number[], uvts: number[]): void {
    const v = new Vector3D();
    for (let i = 0; i * 3 + 2 < verts.length; i++) {
      v.setTo(verts[i * 3]!, verts[i * 3 + 1]!, verts[i * 3 + 2]!);
      const r = m.transformVector(v);
      projectedVerts[i * 2] = r.x / r.w;
      projectedVerts[i * 2 + 1] = r.y / r.w;
      uvts[i * 3 + 2] = 1 / r.w;
    }
  }

  /** Nova matriz que gira `mat` uma fração `percent` na direção de `pos`. */
  static pointTowards(percent: number, mat: Matrix3D, pos: Vector3D, at: Vector3D | null = null, up: Vector3D | null = null): Matrix3D {
    const target = mat.clone();
    target.pointAt(pos, at, up);
    return Matrix3D.interpolate(mat, target, percent);
  }
}
