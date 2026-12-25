import { ReflectiveMaterial } from "./ReflectiveMaterial";
import { LIGHTING, LIT_VERTEX, REFLECTION } from "./shaders";

const FRAGMENT = `${LIGHTING}
${REFLECTION}
mul ft6.xyz, ft5, fc0
mul ft7.xyz, fc2, ft2.y
add ft6.xyz, ft6, ft7
mul ft6.xyz, ft6, fc0.w
mov ft6.w, fc0.w
mov oc, ft6`;

/** Cromado: só o reflexo do cubemap tingido por `color`, mais o brilho da luz. */
export class ChromeMaterial extends ReflectiveMaterial {
  constructor(color = 0xf0f0f0) {
    super(color);
    this.specular = 0.6;
    this.gloss = 90;
  }

  override _sources() {
    return { key: "chrome", vertex: LIT_VERTEX, fragment: FRAGMENT };
  }
}
