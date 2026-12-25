import { describe, expect, it } from "vitest";
import { ColorTransform } from "../src/geom/ColorTransform";
import { Matrix } from "../src/geom/Matrix";
import { Matrix3D } from "../src/geom/Matrix3D";
import { Orientation3D } from "../src/geom/Orientation3D";
import { PerspectiveProjection } from "../src/geom/PerspectiveProjection";
import { Point } from "../src/geom/Point";
import { Rectangle } from "../src/geom/Rectangle";
import { Utils3D } from "../src/geom/Utils3D";
import { Vector3D } from "../src/geom/Vector3D";

const close = (actual: ArrayLike<number>, expected: number[]) => {
  expect(actual.length).toBe(expected.length);
  expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 8));
};
const xyz = (v: Vector3D) => [v.x, v.y, v.z];

describe("Point/Rectangle/ColorTransform", () => {
  it("Point", () => {
    expect(Point.distance(new Point(0, 0), new Point(3, 4))).toBe(5);
    expect(Point.interpolate(new Point(10, 0), new Point(0, 0), 0.25).x).toBe(2.5);
    const p = new Point(3, 4);
    p.normalize(10);
    close([p.x, p.y], [6, 8]);
    expect(String(new Point(1, 2))).toBe("(x=1, y=2)");
  });

  it("Rectangle", () => {
    const a = new Rectangle(0, 0, 10, 10);
    const b = new Rectangle(5, 5, 10, 10);
    expect(String(a.intersection(b))).toBe("(x=5, y=5, w=5, h=5)");
    expect(String(a.union(b))).toBe("(x=0, y=0, w=15, h=15)");
    expect(a.intersects(new Rectangle(10, 0, 5, 5))).toBe(false);
    expect(a.contains(0, 0)).toBe(true);
    expect(a.contains(10, 10)).toBe(false);
    expect(a.containsRect(a.clone())).toBe(true);
    a.left = 2;
    expect([a.x, a.width]).toEqual([2, 8]);
    expect(new Rectangle().union(b).equals(b)).toBe(true);
  });

  it("ColorTransform", () => {
    const c = new ColorTransform();
    c.color = 0x123456;
    expect(c.color).toBe(0x123456);
    expect(c.redMultiplier).toBe(0);
    const a = new ColorTransform(0.5, 1, 1, 1, 10);
    a.concat(new ColorTransform(0.5, 1, 1, 1, 20));
    expect([a.redMultiplier, a.redOffset]).toEqual([0.25, 20]);
  });
});

describe("Matrix", () => {
  it("concat segue a ordem de aplicação e invert desfaz", () => {
    const m = new Matrix();
    m.scale(2, 3);
    m.rotate(Math.PI / 2);
    m.translate(10, 20);
    const p = m.transformPoint(new Point(1, 1));
    close([p.x, p.y], [7, 22]);
    const inv = m.clone();
    inv.invert();
    const q = inv.transformPoint(p);
    close([q.x, q.y], [1, 1]);
    m.concat(inv);
    close([m.a, m.b, m.c, m.d, m.tx, m.ty], [1, 0, 0, 1, 0, 0]);
  });

  it("createBox e createGradientBox", () => {
    const m = new Matrix();
    m.createGradientBox(100, 50, 0, 10, 10);
    close([m.a, m.d, m.tx, m.ty], [100 / 1638.4, 50 / 1638.4, 60, 35]);
  });
});

describe("Matrix3D", () => {
  it("column-major: translação em 12..14 e rotação em Z", () => {
    const m = new Matrix3D();
    m.appendRotation(90, Vector3D.Z_AXIS);
    m.appendTranslation(5, 6, 7);
    close(m.rawData, [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1]);
    close(xyz(m.transformVector(new Vector3D(1, 0, 0))), [5, 7, 7]);
    close(xyz(m.deltaTransformVector(new Vector3D(1, 0, 0))), [0, 1, 0]);
  });

  it("append x prepend e pivô", () => {
    const a = new Matrix3D();
    a.appendTranslation(1, 0, 0);
    a.appendScale(2, 2, 2);
    close(xyz(a.position), [2, 0, 0]);
    const p = new Matrix3D();
    p.appendTranslation(1, 0, 0);
    p.prependScale(2, 2, 2);
    close(xyz(p.position), [1, 0, 0]);
    const r = new Matrix3D();
    r.appendRotation(180, Vector3D.Z_AXIS, new Vector3D(1, 0, 0));
    close(xyz(r.transformVector(new Vector3D(0, 0, 0))), [2, 0, 0]);
  });

  it("invert, determinant, transpose e rawData copiado", () => {
    const m = new Matrix3D([2, 1, 0, 0, 0, 3, 1, 0, 1, 0, 4, 0, 5, 6, 7, 1]);
    expect(m.determinant).toBeCloseTo(25, 8);
    const inv = m.clone();
    expect(inv.invert()).toBe(true);
    inv.append(m);
    close(inv.rawData, new Matrix3D().rawData);
    const t = m.clone();
    t.transpose();
    expect(t.rawData.slice(0, 4)).toEqual([2, 0, 1, 5]);
    m.rawData[0] = 99;
    expect(m.rawData[0]).toBe(2);
    expect(new Matrix3D(new Array(16).fill(0)).invert()).toBe(false);
  });

  it("decompose/recompose em todas as orientações", () => {
    const m = new Matrix3D();
    m.appendScale(2, 3, 4);
    m.appendRotation(30, Vector3D.X_AXIS);
    m.appendRotation(40, Vector3D.Y_AXIS);
    m.appendRotation(50, Vector3D.Z_AXIS);
    m.appendTranslation(1, 2, 3);
    const [t, r, s] = m.decompose();
    close(xyz(t!), [1, 2, 3]);
    close(xyz(r!), [30, 40, 50].map((d) => (d * Math.PI) / 180));
    close(xyz(s!), [2, 3, 4]);
    for (const style of [Orientation3D.EULER_ANGLES, Orientation3D.AXIS_ANGLE, Orientation3D.QUATERNION]) {
      const out = new Matrix3D();
      expect(out.recompose(m.decompose(style), style)).toBe(true);
      close(out.rawData, m.rawData);
    }
  });

  it("interpolate e pointAt", () => {
    const to = new Matrix3D();
    to.appendRotation(90, Vector3D.Z_AXIS);
    to.appendTranslation(10, 0, 0);
    const half = Matrix3D.interpolate(new Matrix3D(), to, 0.5);
    close(xyz(half.position), [5, 0, 0]);
    close(xyz(half.decompose()[1]!), [0, 0, Math.PI / 4]);

    const m = new Matrix3D();
    m.appendScale(2, 2, 2);
    m.appendTranslation(1, 1, 1);
    m.pointAt(new Vector3D(11, 1, 1));
    close(xyz(m.deltaTransformVector(new Vector3D(0, -1, 0))), [2, 0, 0]);
    close(xyz(m.position), [1, 1, 1]);
  });

  it("projeção", () => {
    const pp = new PerspectiveProjection();
    expect(pp.fieldOfView).toBe(55);
    expect(pp.focalLength).toBeCloseTo(480.2455, 3);
    pp.focalLength = 250;
    expect(pp.fieldOfView).toBeCloseTo(90, 8);
    const v = Utils3D.projectVector(pp.toMatrix3D(), new Vector3D(2, 4, 10));
    close([v.x, v.y, v.w], [50, 100, 10]);
    const projected: number[] = [];
    const uvts = [0, 0, 0];
    Utils3D.projectVectors(pp.toMatrix3D(), [2, 4, 10], projected, uvts);
    close(projected, [50, 100]);
    expect(uvts[2]).toBeCloseTo(0.1, 8);
  });
});
