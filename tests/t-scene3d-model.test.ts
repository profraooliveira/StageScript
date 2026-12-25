import { describe, expect, it } from "vitest";
import { Stage } from "../src/display/Stage";
import { MouseEvent } from "../src/events/MouseEvent";
import { ColorMaterial } from "../src/scene3d/ColorMaterial";
import { EnvironmentMap } from "../src/scene3d/EnvironmentMap";
import { View3D } from "../src/scene3d/View3D";
import { fakeCanvas } from "./b-fakes";

describe("ColorMaterial.emissive", () => {
  it("vai para fc5.y, que o shader soma à luz; o padrão é zero", () => {
    const view = new View3D();
    const env = { light: view.scene.light, cameraPosition: view.camera.scenePosition, environmentMap: EnvironmentMap.gradient() };
    const material = new ColorMaterial(0xffffff);
    expect(material._constants(env)[21]).toBe(0);
    material.emissive = 0.8;
    expect(material._constants(env)[21]).toBe(0.8);
    expect(material._sources().fragment).toContain("fc5.yyy");
  });
});

describe("toque com dois dedos", () => {
  it("vira MOUSE_WHEEL e não gera arrasto nem clique", () => {
    const { canvas } = fakeCanvas(100, 100);
    const stage = new Stage(canvas, { width: 100, height: 100 });
    const log: [string, number][] = [];
    for (const type of [MouseEvent.MOUSE_DOWN, MouseEvent.MOUSE_MOVE, MouseEvent.MOUSE_WHEEL, MouseEvent.CLICK]) {
      stage.addEventListener(type, (e: MouseEvent) => log.push([type, e.delta]));
    }
    const touch = (type: string, pointerId: number, clientX: number) =>
      canvas.dispatchEvent(
        Object.assign(new globalThis.Event(type), { pointerType: "touch", pointerId, button: 0, clientX, clientY: 50 }),
      );
    touch("pointerdown", 1, 40);
    touch("pointerdown", 2, 60);
    log.length = 0;
    touch("pointermove", 2, 90);
    touch("pointermove", 2, 70);
    touch("pointerup", 2, 70);
    touch("pointermove", 1, 10);
    touch("pointerup", 1, 10);
    expect(log).toEqual([[MouseEvent.MOUSE_WHEEL, 3], [MouseEvent.MOUSE_WHEEL, -3]]);
    stage._dispose();
  });
});
