import type { Context3D } from "../display3D/Context3D";
import { Context3DProgramType } from "../display3D/Context3DProgramType";
import { Context3DVertexBufferFormat } from "../display3D/Context3DVertexBufferFormat";
import type { Program3D } from "../display3D/Program3D";
import { Matrix3D } from "../geom/Matrix3D";
import type { Vector3D } from "../geom/Vector3D";
import { AGALMiniAssembler } from "../utils3D/AGALMiniAssembler";
import { rgb } from "./color";
import { CubeGeometry } from "./CubeGeometry";
import type { EnvironmentMap } from "./EnvironmentMap";

export const SKY_VERTEX = `m44 op, va0, vc0
mov v0, va0`;

export const SKY_FRAGMENT = `mul ft0, v0, fc1
tex ft0, ft0, fs0 <cube,linear,clamp>
mul ft0, ft0, fc0
mov oc, ft0`;

/** Céu: cubo centrado na câmera, desenhado antes de tudo, sem profundidade. */
export class SkyBox {
  color = 0xffffff;
  private _geometry = new CubeGeometry(2, 2, 2);
  private _programs = new WeakMap<Context3D, Program3D>();

  constructor(public environmentMap: EnvironmentMap) {}

  /** @internal `size`: meia aresta, entre near e far */
  _draw(context: Context3D, viewProjection: Matrix3D, camera: Vector3D, size: number): void {
    let program = this._programs.get(context);
    if (!program) {
      program = context.createProgram();
      program.upload(
        AGALMiniAssembler.assemble(Context3DProgramType.VERTEX, SKY_VERTEX),
        AGALMiniAssembler.assemble(Context3DProgramType.FRAGMENT, SKY_FRAGMENT),
      );
      this._programs.set(context, program);
    }
    const mvp = new Matrix3D();
    mvp.appendScale(size, size, size);
    mvp.appendTranslation(camera.x, camera.y, camera.z);
    mvp.append(viewProjection);
    context.setProgram(program);
    context.setProgramConstantsFromMatrix(Context3DProgramType.VERTEX, 0, mvp, true);
    context.setProgramConstantsFromVector(Context3DProgramType.FRAGMENT, 0, [...rgb(this.color), 1, 1, 1, -1, 1]);
    context.setTextureAt(0, this.environmentMap._texture(context));
    for (const { vertex, index } of this._geometry._buffers(context)) {
      context.setVertexBufferAt(0, vertex, 0, Context3DVertexBufferFormat.FLOAT_3);
      context.setVertexBufferAt(1, null);
      context.setVertexBufferAt(2, null);
      context.drawTriangles(index);
    }
  }
}
