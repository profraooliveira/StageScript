import { describe, expect, it } from "vitest";
import { Vector3D } from "../src/geom/Vector3D";
import { PerspectiveMatrix3D } from "../src/utils3D/PerspectiveMatrix3D";

const project = (m: PerspectiveMatrix3D, x: number, y: number, z: number) => {
  const r = m.rawData;
  const out = [0, 1, 2, 3].map((i) => r[i]! * x + r[i + 4]! * y + r[i + 8]! * z + r[i + 12]!);
  return [out[0]! / out[3]!, out[1]! / out[3]!, out[2]! / out[3]!];
};
const close = (actual: number[], expected: number[]) =>
  actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 6));

describe("PerspectiveMatrix3D", () => {
  it("perspectiveFieldOfViewLH/RH: near→0, far→1", () => {
    const m = new PerspectiveMatrix3D();
    m.perspectiveFieldOfViewLH(Math.PI / 2, 2, 1, 100);
    close(m.rawData, [0.5, 0, 0, 0, 0, 1, 0, 0, 0, 0, 100 / 99, 1, 0, 0, -100 / 99, 0]);
    close(project(m, 0, 0, 1), [0, 0, 0]);
    close(project(m, 200, 100, 100), [1, 1, 1]);
    m.perspectiveFieldOfViewRH(Math.PI / 2, 2, 1, 100);
    close(project(m, 200, 100, -100), [1, 1, 1]);
    close(project(m, 0, 0, -1), [0, 0, 0]);
  });

  it("offCenter e perspectiveLH/RH", () => {
    const m = new PerspectiveMatrix3D();
    m.perspectiveOffCenterLH(-1, 3, -2, 2, 1, 10);
    close(project(m, -1, -2, 1), [-1, -1, 0]);
    close(project(m, 3, 2, 1), [1, 1, 0]);
    m.perspectiveOffCenterRH(-1, 3, -2, 2, 1, 10);
    close(project(m, -1, -2, -1), [-1, -1, 0]);
    close(project(m, 3, 2, -1), [1, 1, 0]);
    m.perspectiveLH(4, 2, 1, 10);
    close(project(m, 2, 1, 1), [1, 1, 0]);
    m.perspectiveRH(4, 2, 1, 10);
    close(project(m, 2, 1, -1), [1, 1, 0]);
  });

  it("ortho", () => {
    const m = new PerspectiveMatrix3D();
    m.orthoLH(800, 600, 0, 10);
    close(project(m, 400, 300, 10), [1, 1, 1]);
    m.orthoRH(800, 600, 1, 10);
    close(project(m, -400, -300, -1), [-1, -1, 0]);
    m.orthoOffCenterLH(0, 800, 600, 0, 0, 1);
    close(project(m, 0, 0, 0), [-1, 1, 0]);
    close(project(m, 800, 600, 1), [1, -1, 1]);
    m.orthoOffCenterRH(0, 800, 600, 0, 0, 1);
    close(project(m, 800, 600, -1), [1, -1, 1]);
  });

  it("lookAtLH/RH", () => {
    const m = new PerspectiveMatrix3D();
    const up = new Vector3D(0, 1, 0);
    m.lookAtLH(new Vector3D(0, 0, -5), new Vector3D(0, 0, 0), up);
    close(project(m, 1, 2, 0), [1, 2, 5]);
    m.lookAtRH(new Vector3D(0, 0, 5), new Vector3D(0, 0, 0), up);
    close(project(m, 1, 2, 0), [1, 2, -5]);
  });
});
