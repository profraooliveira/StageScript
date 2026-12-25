import { DisplayObject } from "./DisplayObject";

export class InteractiveObject extends DisplayObject {
  mouseEnabled = true;
  doubleClickEnabled = false;
  tabEnabled = false;
  tabIndex = -1;
  focusRect: boolean | null = null;

  /** @internal Cursor CSS quando o ponteiro está sobre o objeto, ou null. */
  _cursor(): string | null {
    return null;
  }
}
