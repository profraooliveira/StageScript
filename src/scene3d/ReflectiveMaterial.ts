import type { Context3D } from "../display3D/Context3D";
import type { EnvironmentMap } from "./EnvironmentMap";
import { Material } from "./Material";
import type { RenderEnvironment } from "./RenderEnvironment";

/** Base dos materiais que refletem um cubemap (o próprio ou o da cena). */
export abstract class ReflectiveMaterial extends Material {
  environmentMap: EnvironmentMap | null = null;
  /** 0..1 */
  reflectivity = 1;
  /** refletância de frente (F0 do Fresnel de Schlick) */
  fresnel = 0.04;

  override _constants(env: RenderEnvironment): number[] {
    const data = super._constants(env);
    data[15] = this.reflectivity;
    data[19] = this.fresnel;
    data[31] = 1 - this.fresnel;
    return data;
  }

  override _textures(context: Context3D, env: RenderEnvironment): void {
    context.setTextureAt(0, (this.environmentMap ?? env.environmentMap)._texture(context));
  }
}
