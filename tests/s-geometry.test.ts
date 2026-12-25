import { describe, expect, it } from "vitest";
import { CubeGeometry } from "../src/scene3d/CubeGeometry";
import { CylinderGeometry } from "../src/scene3d/CylinderGeometry";
import { Geometry } from "../src/scene3d/Geometry";
import { PlaneGeometry } from "../src/scene3d/PlaneGeometry";
import { SphereGeometry } from "../src/scene3d/SphereGeometry";
import { fakeContext } from "./s-fakes";

/** a normal da face (ordem anti-horária) concorda com as normais dos vértices */
function outward(g: Geometry): boolean {
  const p = g.positions;
  for (let t = 0; t < g.indices.length; t += 3) {
    const [a, b, c] = [g.indices[t]! * 3, g.indices[t + 1]! * 3, g.indices[t + 2]! * 3];
    const u = [0, 1, 2].map((i) => p[b + i]! - p[a + i]!);
    const v = [0, 1, 2].map((i) => p[c + i]! - p[a + i]!);
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    if (n[0]! * g.normals[a]! + n[1]! * g.normals[a + 1]! + n[2]! * g.normals[a + 2]! <= 0) return false;
  }
  return true;
}

describe("Geometry", () => {
  it("primitivas têm faces para fora e limites corretos", () => {
    for (const g of [new CubeGeometry(2, 4, 6), new PlaneGeometry(2, 2, 3, 3), new SphereGeometry(1), new CylinderGeometry(0.5, 1, 2)]) {
      expect(outward(g)).toBe(true);
    }
    expect(new CubeGeometry(2, 4, 6).bounds.max).toMatchObject({ x: 1, y: 2, z: 3 });
  });

  it("calcula normais quando faltam", () => {
    const g = new Geometry([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect([...g.normals]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    expect(() => new Geometry([0, 0, 0], [0, 1, 2])).toThrow(RangeError);
  });

  it("divide em sub-malhas de até 65.535 vértices sem perder triângulos", () => {
    const vertices = 70002;
    const positions = new Float32Array(vertices * 3).map((_, i) => i);
    const g = new Geometry(positions, null, new Float32Array(vertices * 3));
    const subs = g.subGeometries;
    expect(subs.length).toBe(2);
    expect(subs.every((s) => s.numVertices <= 65535)).toBe(true);
    expect(subs.reduce((n, s) => n + s.indices.length, 0)).toBe(vertices);
    const last = subs[1]!;
    const first = last.indices[0]!;
    expect(last.vertexData[first * 8]).toBe(subs[0]!.numVertices * 3);

    const { context, of } = fakeContext();
    expect(g._buffers(context)).toHaveLength(2);
    g._buffers(context);
    expect(of("createBuffer")).toHaveLength(4);
    g.invalidate();
    expect(of("deleteBuffer")).toHaveLength(4);
  });
});
