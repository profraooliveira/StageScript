import { Event } from "../events/Event";
import type { Vector3D } from "../geom/Vector3D";

/** Evento de mouse sobre um objeto 3D; borbulha pelo grafo de cena. */
export class MouseEvent3D extends Event {
  static readonly CLICK = "click3d";
  static readonly MOUSE_OVER = "mouseOver3d";
  static readonly MOUSE_OUT = "mouseOut3d";

  constructor(
    type: string,
    public stageX = 0,
    public stageY = 0,
    /** ponto atingido, no mundo (null no MOUSE_OUT) */
    public scenePosition: Vector3D | null = null,
  ) {
    super(type, true, false);
  }

  override clone(): MouseEvent3D {
    return new MouseEvent3D(this.type, this.stageX, this.stageY, this.scenePosition);
  }
}
