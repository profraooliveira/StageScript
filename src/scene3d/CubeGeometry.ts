import { Geometry } from "./Geometry";

/** Caixa centrada na origem; cada face tem vértices, normal e UV próprios. */
export class CubeGeometry extends Geometry {
  constructor(width = 1, height = 1, depth = 1) {
    super();
    const h = [width / 2, height / 2, depth / 2] as const;
    // normal, eixo u (direita da face) e eixo v (cima da face)
    const faces = [
      [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
      [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
      [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
      [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
      [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
      [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
    ] as const;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    faces.forEach(([n, u, v], f) => {
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        for (let i = 0; i < 3; i++) positions.push((n[i]! + u[i]! * a + v[i]! * b) * h[i]!);
        normals.push(...n);
        uvs.push((a + 1) / 2, (1 - b) / 2);
      }
      const o = f * 4;
      indices.push(o, o + 1, o + 2, o, o + 2, o + 3);
    });
    this.setData(positions, indices, normals, uvs);
  }
}
