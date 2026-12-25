import { Geometry } from "./Geometry";

/** Plano horizontal (XZ) com a normal para +y, centrado na origem. */
export class PlaneGeometry extends Geometry {
  constructor(width = 1, depth = 1, segmentsW = 1, segmentsD = 1) {
    super();
    const sw = Math.max(1, Math.floor(segmentsW));
    const sd = Math.max(1, Math.floor(segmentsD));
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let j = 0; j <= sd; j++) {
      for (let i = 0; i <= sw; i++) {
        positions.push((i / sw - 0.5) * width, 0, (j / sd - 0.5) * depth);
        normals.push(0, 1, 0);
        uvs.push(i / sw, j / sd);
      }
    }
    for (let j = 0; j < sd; j++) {
      for (let i = 0; i < sw; i++) {
        const a = j * (sw + 1) + i;
        const c = a + sw + 1;
        indices.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
    this.setData(positions, indices, normals, uvs);
  }
}
