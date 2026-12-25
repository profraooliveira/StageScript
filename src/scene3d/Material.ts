import type { Context3D } from "../display3D/Context3D";
import { Context3DProgramType } from "../display3D/Context3DProgramType";
import type { Program3D } from "../display3D/Program3D";
import { AGALMiniAssembler } from "../utils3D/AGALMiniAssembler";
import { rgb } from "./color";
import type { RenderEnvironment } from "./RenderEnvironment";

const programs = new WeakMap<Context3D, Map<string, Program3D>>();

/**
 * Base dos materiais. Cor, alpha e demais parâmetros são constantes de shader: podem mudar
 * a cada quadro sem recompilar. O programa é compartilhado pelos materiais da mesma classe.
 */
export abstract class Material {
  name = "";
  color: number;
  alpha = 1;
  /** desenha também o verso */
  doubleSided = false;
  /** força do especular (0..1) e expoente de Blinn-Phong */
  specular = 0.3;
  gloss = 32;

  constructor(color = 0xcccccc) {
    this.color = color;
  }

  /** Transparentes são desenhados depois, de trás para frente e sem escrever profundidade. */
  get transparent(): boolean { return this.alpha < 1; }

  /** Cópia independente; texturas e cubemaps são compartilhados. */
  clone(): this {
    return Object.assign(Object.create(Object.getPrototypeOf(this)) as this, this);
  }

  /** @internal fontes AGAL; `key` identifica o programa compilado */
  abstract _sources(): { key: string; vertex: string; fragment: string };

  /** @internal registradores fc0..fc7 */
  _constants(env: RenderEnvironment): number[] {
    const { light, cameraPosition: camera } = env;
    const d = light.direction.clone();
    d.normalize();
    return [
      ...rgb(this.color), this.alpha,
      -d.x, -d.y, -d.z, 0,
      ...rgb(light.color, light.intensity), Math.max(1, this.gloss),
      ...rgb(light.ambientColor, light.ambient), 0,
      camera.x, camera.y, camera.z, 0,
      this.specular, 1, 0, 0,
      1, 1, -1, 0,
      0, 1, 5, 1,
    ];
  }

  /** @internal liga as texturas usadas pelo programa */
  _textures(_context: Context3D, _env: RenderEnvironment): void {}

  /** @internal */
  _bind(context: Context3D, env: RenderEnvironment): void {
    const { key, vertex, fragment } = this._sources();
    let cache = programs.get(context);
    if (!cache) programs.set(context, (cache = new Map()));
    let program = cache.get(key);
    if (!program) {
      program = context.createProgram();
      program.upload(
        AGALMiniAssembler.assemble(Context3DProgramType.VERTEX, vertex),
        AGALMiniAssembler.assemble(Context3DProgramType.FRAGMENT, fragment),
      );
      cache.set(key, program);
    }
    context.setProgram(program);
    context.setProgramConstantsFromVector(Context3DProgramType.FRAGMENT, 0, this._constants(env));
    this._textures(context, env);
  }
}
