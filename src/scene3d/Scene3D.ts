import { DirectionalLight } from "./DirectionalLight";
import { Object3D } from "./Object3D";
import type { SkyBox } from "./SkyBox";

/** Raiz do grafo de cena, com a luz e o céu. */
export class Scene3D extends Object3D {
  light = new DirectionalLight();
  skyBox: SkyBox | null = null;
}
