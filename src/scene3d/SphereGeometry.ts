import { Geometry } from "./Geometry";

export class SphereGeometry extends Geometry {
  constructor(radius = 0.5, segmentsW = 24, segmentsH = 16) {
    super();
    const sw = Math.max(3, Math.floor(segmentsW));
    const sh = Math.max(2, Math.floor(segmentsH));
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let j = 0; j <= sh; j++) {
      const phi = (j / sh) * Math.PI;
      for (let i = 0; i <= sw; i++) {
        const theta = (i / sw) * Math.PI * 2;
        const x = Math.sin(phi) * Math.sin(theta);
        const y = Math.cos(phi);
        const z = Math.sin(phi) * Math.cos(theta);
        positions.push(x * radius, y * radius, z * radius);
        normals.push(x, y, z);
        uvs.push(i / sw, j / sh);
      }
    }
    for (let j = 0; j < sh; j++) {
      for (let i = 0; i < sw; i++) {
        const a = j * (sw + 1) + i;
        const c = a + sw + 1;
        if (j > 0) indices.push(a, c, a + 1);
        if (j < sh - 1) indices.push(a + 1, c, c + 1);
      }
    }
    this.setData(positions, indices, normals, uvs);
  }
}
