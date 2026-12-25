import { Vector3D } from "../geom/Vector3D";

/** Luz direcional mais luz ambiente. `direction` é o sentido em que a luz viaja. */
export class DirectionalLight {
  direction: Vector3D;
  color = 0xffffff;
  intensity = 0.9;
  ambientColor = 0xffffff;
  ambient = 0.3;

  constructor(x = -0.4, y = -1, z = -0.6) {
    this.direction = new Vector3D(x, y, z);
  }
}
