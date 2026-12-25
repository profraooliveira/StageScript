import type { Vector3D } from "../geom/Vector3D";
import type { Mesh } from "./Mesh";

export interface PickResult {
  readonly mesh: Mesh;
  /** distância ao longo do raio */
  readonly distance: number;
  /** ponto atingido, no mundo */
  readonly position: Vector3D;
}
