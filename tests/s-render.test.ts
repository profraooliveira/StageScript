import { describe, expect, it } from "vitest";
import { Context3D } from "../src/display3D/Context3D";
import { Stage } from "../src/display/Stage";
import { MouseEvent } from "../src/events/MouseEvent";
import { CarPaintMaterial } from "../src/scene3d/CarPaintMaterial";
import { ChromeMaterial } from "../src/scene3d/ChromeMaterial";
import { ColorMaterial } from "../src/scene3d/ColorMaterial";
import { CubeGeometry } from "../src/scene3d/CubeGeometry";
import { EnvironmentMap } from "../src/scene3d/EnvironmentMap";
import { GlassMaterial } from "../src/scene3d/GlassMaterial";
import { Mesh } from "../src/scene3d/Mesh";
import { MouseEvent3D } from "../src/scene3d/MouseEvent3D";
import { SKY_FRAGMENT, SKY_VERTEX, SkyBox } from "../src/scene3d/SkyBox";
import { TextureMaterial } from "../src/scene3d/TextureMaterial";
import { View3D } from "../src/scene3d/View3D";
import { AGALMiniAssembler } from "../src/utils3D/AGALMiniAssembler";
import { fakeContext, fakeGL } from "./s-fakes";

const image = { width: 2, height: 2, pixels: new Uint8Array(16).fill(255) };

describe("materiais", () => {
  it("todos os shaders AGAL viram GLSL", () => {
    const materials = [new ColorMaterial(), new TextureMaterial(image), new CarPaintMaterial(), new ChromeMaterial(), new GlassMaterial()];
    for (const material of materials) {
      const { vertex, fragment } = material._sources();
      const vs = AGALMiniAssembler.assemble("vertex", vertex);
      const fs = AGALMiniAssembler.assemble("fragment", fragment);
      expect(vs.glsl).toContain("gl_Position");
      expect(fs.glsl).toContain("gl_FragColor");
      // todo varying lido no fragmento é escrito no vértice
      for (const [, name] of fs.glsl.matchAll(/varying vec4 (v\d);/g)) expect(vs.glsl).toContain(`varying vec4 ${name};`);
    }
    expect(AGALMiniAssembler.assemble("vertex", SKY_VERTEX).glsl).toContain("vc[0]");
    expect(AGALMiniAssembler.assemble("fragment", SKY_FRAGMENT).glsl).toContain("textureCube");
  });

  it("trocar cor e metálico não recompila o programa", () => {
    const { context, of } = fakeContext();
    const env = { light: new View3D().scene.light, cameraPosition: new View3D().camera.scenePosition, environmentMap: EnvironmentMap.gradient() };
    const paint = new CarPaintMaterial(0xff0000);
    paint._bind(context, env);
    expect(paint._constants(env).slice(0, 4)).toEqual([1, 0, 0, 1]);
    paint.color = 0x0000ff;
    paint.metallic = true;
    paint._bind(context, env);
    expect(paint._constants(env)[22]).toBeGreaterThan(0);
    paint.clone()._bind(context, env);
    expect(of("linkProgram")).toHaveLength(1);
    expect(paint.clone()).toBeInstanceOf(CarPaintMaterial);
  });
});

/** palco sem canvas com um Context3D falso no lugar do Stage3D real */
function mount() {
  const fake = fakeGL();
  const stage = new Stage(undefined, { width: 800, height: 600 });
  const view = new View3D();
  stage.addChild(view);
  const context = new Context3D(fake.gl);
  (stage.stage3Ds[0] as any)._context3D = context;
  return { ...fake, stage, view, context };
}

function cube(view: View3D, z: number, material: ColorMaterial | GlassMaterial, name: string): Mesh {
  const mesh = view.scene.addChild(new Mesh(new CubeGeometry(), material));
  mesh.z = z;
  mesh.name = name;
  return mesh;
}

describe("View3D", () => {
  it("desenha opacos de frente para trás e depois transparentes de trás para frente sem escrever profundidade", () => {
    const { view, calls, of, gl } = mount();
    // cada malha é identificada pelo vermelho do material, que vai em fc0
    const red = (r: number) => r << 16;
    cube(view, -4, new ColorMaterial(red(10)), "longe");
    cube(view, 0, new GlassMaterial(red(40), 0.5), "vidroPerto");
    cube(view, 2, new ColorMaterial(red(20)), "perto");
    cube(view, -2, new ColorMaterial(red(30), 0.5), "vidroLonge");
    view.render();

    let depthWrite = true;
    let color = 0;
    const draws: [number, boolean][] = [];
    for (const [name, ...args] of calls) {
      if (name === "depthMask") depthWrite = args[0] as boolean;
      if (name === "uniform4fv" && args[0] === "fc") color = Math.round((args[1] as Float32Array)[0]! * 255);
      if (name === "drawElements") draws.push([color, depthWrite]);
    }
    expect(draws).toEqual([[20, true], [10, true], [30, false], [40, false]]);
    expect(of("blendFunc").at(-1)).toEqual([gl.ONE, gl.ONE_MINUS_SRC_ALPHA]);
    expect(of("cullFace").at(-1)).toEqual([gl.FRONT]);
    expect(of("viewport").at(-1)).toEqual([0, 0, 800, 600]);
  });

  it("céu vem primeiro, sem profundidade; textura e escala negativa funcionam", () => {
    const { view, of, gl } = mount();
    view.scene.skyBox = new SkyBox(EnvironmentMap.gradient());
    const mesh = view.scene.addChild(new Mesh(new CubeGeometry(), new TextureMaterial({ width: 3, height: 3, pixels: new Uint8Array(36) })));
    mesh.scaleX = -1;
    view.render();
    expect(of("drawElements")).toHaveLength(2);
    expect(of("depthFunc").map((c) => c[0])).toContain(gl.ALWAYS);
    expect(of("cullFace").at(-1)).toEqual([gl.BACK]);
    expect(of("texImage2D").some((c) => c[0] === gl.TEXTURE_2D && c[3] === 4)).toBe(true);
  });

  it("picking devolve a malha mais próxima e ignora invisíveis", () => {
    const { view } = mount();
    const front = cube(view, 2, new ColorMaterial(), "frente");
    const back = cube(view, -2, new ColorMaterial(), "atras");
    expect(view.pick(400, 300)).toBe(front);
    expect(view.pickHit(400, 300)!.position.z).toBeCloseTo(2.5, 5);
    front.visible = false;
    expect(view.pick(400, 300)).toBe(back);
    expect(view.pick(2, 2)).toBeNull();
    back.x = 30;
    expect(view.pick(400, 300)).toBeNull();
  });

  it("o raio erra dentro da caixa mas fora dos triângulos", () => {
    const { view } = mount();
    const mesh = view.scene.addChild(new Mesh(new CubeGeometry()));
    mesh.geometry.setData([-1, -1, 0, -0.2, -1, 0, -1, -0.2, 0, 1, 1, 0, 0.2, 1, 0, 1, 0.2, 0]);
    expect(view.pick(400, 300)).toBeNull();
  });

  it("despacha CLICK/OVER/OUT; arrastar não é clique", () => {
    const { view, stage } = mount();
    const group = view.scene.addChild(cube(view, 0, new ColorMaterial(), "roda"));
    const seen: string[] = [];
    for (const type of [MouseEvent3D.CLICK, MouseEvent3D.MOUSE_OVER, MouseEvent3D.MOUSE_OUT]) {
      view.scene.addEventListener(type, (e: MouseEvent3D) => seen.push(`${e.type}:${(e.target as Mesh).name}`));
    }
    stage._injectMouse(MouseEvent.MOUSE_MOVE, 400, 300);
    stage._injectMouse(MouseEvent.MOUSE_DOWN, 400, 300);
    stage._injectMouse(MouseEvent.MOUSE_UP, 401, 300);
    stage._injectMouse(MouseEvent.MOUSE_MOVE, 5, 5);
    expect(seen).toEqual(["mouseOver3d:roda", "click3d:roda", "mouseOut3d:roda"]);
    seen.length = 0;
    stage._injectMouse(MouseEvent.MOUSE_DOWN, 400, 300);
    stage._injectMouse(MouseEvent.MOUSE_UP, 440, 300);
    expect(seen).toEqual([]);
    stage.removeChild(view);
    stage._injectMouse(MouseEvent.MOUSE_DOWN, 400, 300);
    stage._injectMouse(MouseEvent.MOUSE_UP, 400, 300);
    expect(seen).toEqual([]);
    expect(group.parent).toBe(view.scene);
  });
});
