import type { DisplayObject } from "./DisplayObject";
import { InteractiveObject } from "./InteractiveObject";

/** Os estados não entram na lista de exibição: state.parent e state.stage são null. */
export class SimpleButton extends InteractiveObject {
  upState: DisplayObject | null;
  overState: DisplayObject | null;
  downState: DisplayObject | null;
  hitTestState: DisplayObject | null;
  enabled = true;
  useHandCursor = true;
  trackAsMenu = false;
  /** @internal Definido pelo Stage conforme o mouse. */
  _mouseState: "up" | "over" | "down" = "up";

  constructor(
    upState: DisplayObject | null = null,
    overState: DisplayObject | null = null,
    downState: DisplayObject | null = null,
    hitTestState: DisplayObject | null = null,
  ) {
    super();
    this.upState = upState;
    this.overState = overState;
    this.downState = downState;
    this.hitTestState = hitTestState;
  }

  override _displayChildren(): readonly DisplayObject[] {
    const state = !this.enabled
      ? this.upState
      : this._mouseState === "down"
        ? this.downState
        : this._mouseState === "over"
          ? this.overState
          : this.upState;
    return state ? [state] : [];
  }

  override _cursor(): string | null {
    return this.enabled && this.useHandCursor ? "pointer" : null;
  }
}
