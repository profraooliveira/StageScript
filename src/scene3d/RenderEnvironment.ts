import type { Vector3D } from "../geom/Vector3D";
import type { DirectionalLight } from "./DirectionalLight";
import type { EnvironmentMap } from "./EnvironmentMap";

/** O que os materiais precisam saber do quadro. */
export interface RenderEnvironment {
  readonly light: DirectionalLight;
  readonly cameraPosition: Vector3D;
  /** reflexo usado por materiais sem `environmentMap` próprio */
  readonly environmentMap: EnvironmentMap;
}
