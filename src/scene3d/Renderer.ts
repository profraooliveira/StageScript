import type { Context3D } from "../display3D/Context3D";
import { Context3DBlendFactor } from "../display3D/Context3DBlendFactor";
import { Context3DCompareMode } from "../display3D/Context3DCompareMode";
import { Context3DProgramType } from "../display3D/Context3DProgramType";
import { Context3DTriangleFace } from "../display3D/Context3DTriangleFace";
import { Context3DVertexBufferFormat } from "../display3D/Context3DVertexBufferFormat";
import type { Matrix3D } from "../geom/Matrix3D";
import { Vector3D } from "../geom/Vector3D";
import type { Camera3D } from "./Camera3D";
import { rgb } from "./color";
import { EnvironmentMap } from "./EnvironmentMap";
import { Mesh } from "./Mesh";
import type { Object3D } from "./Object3D";
import type { RenderEnvironment } from "./RenderEnvironment";
import type { Scene3D } from "./Scene3D";

interface Item {
  mesh: Mesh;
  model: Matrix3D;
  /** distância ao quadrado da câmera ao centro da malha */
  distance: number;
}

function collect(node: Object3D, parent: Matrix3D | null, camera: Vector3D, out: Item[]): void {
  if (!node.visible) return;
  const model = node.transform;
  if (parent) model.append(parent);
  if (node instanceof Mesh && node.geometry.numTriangles) {
    const { min, max } = node.geometry.bounds;
    const center = model.transformVector(new Vector3D((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2));
    out.push({ mesh: node, model, distance: center.subtract(camera).lengthSquared });
  }
  for (const child of node._children) collect(child, model, camera, out);
}

/** Desenha uma cena em um Context3D: céu, opacos de frente para trás, transparentes de trás para frente. */
export class Renderer {
  private _environment: EnvironmentMap | null = null;

  render(context: Context3D, scene: Scene3D, camera: Camera3D, aspectRatio: number, backgroundColor = 0): void {
    const eye = camera.sceneTransform.position;
    const viewProjection = camera.viewProjection(aspectRatio);
    const items: Item[] = [];
    collect(scene, null, eye, items);
    const opaque = items.filter((i) => !i.mesh.material.transparent).sort((a, b) => a.distance - b.distance);
    const transparent = items.filter((i) => i.mesh.material.transparent).sort((a, b) => b.distance - a.distance);
    const env: RenderEnvironment = {
      light: scene.light,
      cameraPosition: eye,
      environmentMap: scene.skyBox?.environmentMap ?? (this._environment ??= EnvironmentMap.gradient()),
    };

    context.clear(...rgb(backgroundColor), 1);
    context.setBlendFactors(Context3DBlendFactor.ONE, Context3DBlendFactor.ZERO);
    if (scene.skyBox) {
      context.setDepthTest(false, Context3DCompareMode.ALWAYS);
      context.setCulling(Context3DTriangleFace.NONE);
      scene.skyBox._draw(context, viewProjection, eye, (camera.near + camera.far) / 4);
    }

    context.setDepthTest(true, Context3DCompareMode.LESS_EQUAL);
    for (const item of opaque) this._draw(context, item, viewProjection, env);
    if (transparent.length) {
      // os shaders entregam alpha pré-multiplicado
      context.setBlendFactors(Context3DBlendFactor.ONE, Context3DBlendFactor.ONE_MINUS_SOURCE_ALPHA);
      context.setDepthTest(false, Context3DCompareMode.LESS_EQUAL);
      for (const item of transparent) this._draw(context, item, viewProjection, env);
      context.setDepthTest(true, Context3DCompareMode.LESS_EQUAL);
    }
    context.present();
  }

  private _draw(context: Context3D, { mesh, model }: Item, viewProjection: Matrix3D, env: RenderEnvironment): void {
    const material = mesh.material;
    const mvp = model.clone();
    mvp.append(viewProjection);
    const normal = model.clone();
    if (normal.invert()) normal.transpose();

    material._bind(context, env);
    context.setProgramConstantsFromMatrix(Context3DProgramType.VERTEX, 0, mvp, true);
    context.setProgramConstantsFromMatrix(Context3DProgramType.VERTEX, 4, model, true);
    context.setProgramConstantsFromMatrix(Context3DProgramType.VERTEX, 8, normal, true);
    // a frente das malhas é anti-horária; no Context3D (frente horária) o verso é o "FRONT".
    // Escala negativa espelha os triângulos.
    context.setCulling(
      material.doubleSided
        ? Context3DTriangleFace.NONE
        : model.determinant < 0
          ? Context3DTriangleFace.BACK
          : Context3DTriangleFace.FRONT,
    );
    for (const { vertex, index } of mesh.geometry._buffers(context)) {
      context.setVertexBufferAt(0, vertex, 0, Context3DVertexBufferFormat.FLOAT_3);
      context.setVertexBufferAt(1, vertex, 3, Context3DVertexBufferFormat.FLOAT_3);
      context.setVertexBufferAt(2, vertex, 6, Context3DVertexBufferFormat.FLOAT_2);
      context.drawTriangles(index);
    }
  }
}
