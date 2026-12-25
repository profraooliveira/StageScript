import { Geometry } from "./Geometry";

/** Cilindro (ou cone) ao longo do eixo Y, com tampas. */
export class CylinderGeometry extends Geometry {
  constructor(topRadius = 0.5, bottomRadius = 0.5, height = 1, segments = 24) {
    super();
    const s = Math.max(3, Math.floor(segments));
    const h = height / 2;
    const slope = (bottomRadius - topRadius) / (height || 1);
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= s; i++) {
      const theta = (i / s) * Math.PI * 2;
      const x = Math.sin(theta);
      const z = Math.cos(theta);
      const length = Math.hypot(1, slope);
      positions.push(x * topRadius, h, z * topRadius, x * bottomRadius, -h, z * bottomRadius);
      normals.push(x / length, slope / length, z / length, x / length, slope / length, z / length);
      uvs.push(i / s, 0, i / s, 1);
    }
    for (let i = 0; i < s; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    for (const [y, radius, up] of [[h, topRadius, 1], [-h, bottomRadius, -1]] as const) {
      if (radius <= 0) continue;
      const center = positions.length / 3;
      positions.push(0, y, 0);
      normals.push(0, up, 0);
      uvs.push(0.5, 0.5);
      for (let i = 0; i <= s; i++) {
        const theta = (i / s) * Math.PI * 2;
        positions.push(Math.sin(theta) * radius, y, Math.cos(theta) * radius);
        normals.push(0, up, 0);
        uvs.push(0.5 + Math.sin(theta) / 2, 0.5 + Math.cos(theta) / 2);
      }
      for (let i = 0; i < s; i++) {
        if (up > 0) indices.push(center, center + 1 + i, center + 2 + i);
        else indices.push(center, center + 2 + i, center + 1 + i);
      }
    }
    this.setData(positions, indices, normals, uvs);
  }
}
