import { ColorMaterial } from "./ColorMaterial";
import type { Geometry } from "./Geometry";
import type { Material } from "./Material";
import { Object3D } from "./Object3D";

export class Mesh extends Object3D {
  constructor(
    public geometry: Geometry,
    public material: Material = new ColorMaterial(),
  ) {
    super();
  }

  override clone(): Mesh {
    return this._copyTo(new Mesh(this.geometry, this.material));
  }
}
