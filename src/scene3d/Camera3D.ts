import { Matrix3D } from "../geom/Matrix3D";
import { Vector3D } from "../geom/Vector3D";
import { PerspectiveMatrix3D } from "../utils3D/PerspectiveMatrix3D";
import { Object3D } from "./Object3D";

/** Câmera em perspectiva; olha para o -z local. */
export class Camera3D extends Object3D {
  /** ângulo vertical, em graus */
  fieldOfView: number;
  near: number;
  far: number;

  constructor(fieldOfView = 60, near = 0.1, far = 1000) {
    super();
    this.fieldOfView = fieldOfView;
    this.near = near;
    this.far = far;
    this.z = 10;
  }

  /** Aponta a câmera para um ponto do mundo. */
  lookAt(target: Vector3D, up: Vector3D = Vector3D.Y_AXIS): void {
    let goal = target;
    if (this.parent) {
      const inverse = this.parent.sceneTransform;
      inverse.invert();
      goal = inverse.transformVector(target);
    }
    const position = new Vector3D(this.x, this.y, this.z);
    const back = position.subtract(goal);
    if (back.normalize() === 0) return;
    let right = up.crossProduct(back);
    if (right.lengthSquared < 1e-10) right = new Vector3D(0, 0, -1).crossProduct(back);
    right.normalize();
    const top = back.crossProduct(right);
    this.transform = new Matrix3D([
      right.x, right.y, right.z, 0,
      top.x, top.y, top.z, 0,
      back.x, back.y, back.z, 0,
      position.x, position.y, position.z, 1,
    ]);
  }

  /** mundo → clip-space, na convenção do Context3D (z em 0..w). */
  viewProjection(aspectRatio: number): Matrix3D {
    const view = this.sceneTransform;
    view.invert();
    const projection = new PerspectiveMatrix3D();
    projection.perspectiveFieldOfViewRH((this.fieldOfView * Math.PI) / 180, aspectRatio, this.near, this.far);
    view.append(projection);
    return view;
  }

  /** Raio no mundo que passa por um ponto da tela em coordenadas normalizadas (-1..1, y para cima). */
  getRay(ndcX: number, ndcY: number, aspectRatio: number): { origin: Vector3D; direction: Vector3D } {
    const tan = Math.tan((this.fieldOfView * Math.PI) / 360);
    const world = this.sceneTransform;
    const direction = world.deltaTransformVector(new Vector3D(ndcX * tan * aspectRatio, ndcY * tan, -1));
    direction.normalize();
    return { origin: world.position, direction };
  }
}
