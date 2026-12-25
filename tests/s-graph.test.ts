import { describe, expect, it } from "vitest";
import { Vector3D } from "../src/geom/Vector3D";
import { Camera3D } from "../src/scene3d/Camera3D";
import { CubeGeometry } from "../src/scene3d/CubeGeometry";
import { Mesh } from "../src/scene3d/Mesh";
import { MouseEvent3D } from "../src/scene3d/MouseEvent3D";
import { Object3D } from "../src/scene3d/Object3D";
import { OrbitController } from "../src/scene3d/OrbitController";

const near = (v: Vector3D, x: number, y: number, z: number) => {
  expect(v.x).toBeCloseTo(x, 5);
  expect(v.y).toBeCloseTo(y, 5);
  expect(v.z).toBeCloseTo(z, 5);
};

describe("Object3D", () => {
  it("monta hierarquia, busca por nome e recusa ciclos", () => {
    const car = new Object3D();
    const body = car.addChild(new Object3D());
    body.name = "carroceria";
    const door = body.addChild(new Object3D());
    door.name = "porta";
    expect(car.numChildren).toBe(1);
    expect(car.getChildByName("porta")).toBeNull();
    expect(car.findChild("porta")).toBe(door);
    expect(car.contains(door)).toBe(true);
    expect(() => door.addChild(car)).toThrow();
    const other = new Object3D();
    other.addChild(door);
    expect(door.parent).toBe(other);
    expect(body.numChildren).toBe(0);
    expect(() => body.removeChild(door)).toThrow();
  });

  it("compõe sceneTransform (rotação em graus, escala e hierarquia)", () => {
    const parent = new Object3D();
    parent.x = 10;
    parent.rotationY = 90;
    const child = parent.addChild(new Object3D());
    child.x = 2;
    // +x girado 90° em Y vai para -z
    near(child.scenePosition, 10, 0, -2);
    parent.scaleX = parent.scaleY = parent.scaleZ = 2;
    near(child.scenePosition, 10, 0, -4);
  });

  it("gira em torno do pivô sem mover ao trocar o pivô", () => {
    const door = new Object3D();
    door.rotationY = 90;
    const before = door.transform.rawData;
    door.pivot = new Vector3D(1, 0, 0);
    door.transform.rawData.forEach((v, i) => expect(v).toBeCloseTo(before[i]!, 5));
    door.rotationY = 0;
    door.pivot = new Vector3D(1, 0, 0);
    const hinge = door.transform.transformVector(new Vector3D(1, 0, 0));
    door.rotationY = 70;
    near(door.transform.transformVector(new Vector3D(1, 0, 0)), hinge.x, hinge.y, hinge.z);
  });

  it("transform atribuída é preservada e decomposta nos componentes", () => {
    const a = new Object3D();
    Object.assign(a, { x: 1, y: 2, z: 3, rotationX: 10, rotationY: 20, rotationZ: 30, scaleX: 2, scaleY: 3, scaleZ: 4 });
    const b = new Object3D();
    b.transform = a.transform;
    expect(b.rotationY).toBeCloseTo(20, 5);
    expect(b.scaleZ).toBeCloseTo(4, 5);
    expect(b.z).toBeCloseTo(3, 5);
    b.x = 1; // recompõe a partir dos componentes
    b.transform.rawData.forEach((v, i) => expect(v).toBeCloseTo(a.transform.rawData[i]!, 5));
  });

  it("MouseEvent3D borbulha pelo grafo e clone compartilha geometria", () => {
    const root = new Object3D();
    const mesh = root.addChild(new Mesh(new CubeGeometry()));
    const seen: unknown[] = [];
    root.addEventListener(MouseEvent3D.CLICK, (e: MouseEvent3D) => seen.push(e.target, e.currentTarget, e.stageX));
    mesh.dispatchEvent(new MouseEvent3D(MouseEvent3D.CLICK, 7, 8));
    expect(seen).toEqual([mesh, root, 7]);
    const copy = root.clone().getChildAt(0) as Mesh;
    expect(copy).toBeInstanceOf(Mesh);
    expect(copy.geometry).toBe(mesh.geometry);
  });
});

describe("Camera3D e OrbitController", () => {
  it("lookAt centra o alvo na tela", () => {
    const camera = new Camera3D();
    camera.x = 5;
    camera.y = 4;
    camera.z = 3;
    camera.lookAt(new Vector3D(1, 0, 0));
    const clip = camera.viewProjection(1.5).transformVector(new Vector3D(1, 0, 0));
    expect(clip.x / clip.w).toBeCloseTo(0, 5);
    expect(clip.y / clip.w).toBeCloseTo(0, 5);
    expect(clip.w).toBeGreaterThan(0);
  });

  it("respeita limites de inclinação e distância", () => {
    const camera = new Camera3D();
    const orbit = new OrbitController(camera);
    orbit.maxTiltAngle = 45;
    orbit.maxDistance = 20;
    orbit.tiltAngle = 89;
    orbit.distance = 500;
    expect(orbit.tiltAngle).toBe(45);
    expect(orbit.distance).toBe(20);
    expect(camera.y).toBeCloseTo(20 * Math.SQRT1_2, 4);
    orbit.tiltAngle = 0;
    orbit.panAngle = 90;
    near(camera.scenePosition, 20, 0, 0);
  });
});
