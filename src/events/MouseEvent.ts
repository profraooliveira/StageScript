import { Event } from "./Event";

export class MouseEvent extends Event {
  static readonly CLICK = "click";
  static readonly DOUBLE_CLICK = "doubleClick";
  static readonly MOUSE_DOWN = "mouseDown";
  static readonly MOUSE_UP = "mouseUp";
  static readonly MOUSE_MOVE = "mouseMove";
  static readonly MOUSE_OVER = "mouseOver";
  static readonly MOUSE_OUT = "mouseOut";
  static readonly ROLL_OVER = "rollOver";
  static readonly ROLL_OUT = "rollOut";
  static readonly MOUSE_WHEEL = "mouseWheel";
  static readonly RIGHT_CLICK = "rightClick";
  static readonly RIGHT_MOUSE_DOWN = "rightMouseDown";
  static readonly RIGHT_MOUSE_UP = "rightMouseUp";
  static readonly MIDDLE_CLICK = "middleClick";
  static readonly MIDDLE_MOUSE_DOWN = "middleMouseDown";
  static readonly MIDDLE_MOUSE_UP = "middleMouseUp";
  static readonly RELEASE_OUTSIDE = "releaseOutside";
  static readonly CONTEXT_MENU = "contextMenu";

  localX: number;
  localY: number;
  relatedObject: any;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  buttonDown: boolean;
  delta: number;
  private _stageX: number | undefined;
  private _stageY: number | undefined;

  constructor(type: string, bubbles = true, cancelable = false, localX = NaN, localY = NaN, relatedObject: any = null,
    ctrlKey = false, altKey = false, shiftKey = false, buttonDown = false, delta = 0) {
    super(type, bubbles, cancelable);
    this.localX = localX;
    this.localY = localY;
    this.relatedObject = relatedObject;
    this.ctrlKey = ctrlKey;
    this.altKey = altKey;
    this.shiftKey = shiftKey;
    this.buttonDown = buttonDown;
    this.delta = delta;
  }

  /** Se não for definido pelo Stage, é calculado a partir de localX/localY e do alvo. */
  get stageX(): number { return this._stageX ?? this._toStage()?.x ?? NaN; }
  set stageX(value: number) { this._stageX = value; }
  get stageY(): number { return this._stageY ?? this._toStage()?.y ?? NaN; }
  set stageY(value: number) { this._stageY = value; }

  private _toStage(): { x: number; y: number } | undefined {
    if (!this.target?.localToGlobal || Number.isNaN(this.localX) || Number.isNaN(this.localY)) return undefined;
    return this.target.localToGlobal({ x: this.localX, y: this.localY });
  }

  updateAfterEvent(): void {}

  override clone(): MouseEvent {
    const e = new MouseEvent(this.type, this.bubbles, this.cancelable, this.localX, this.localY, this.relatedObject,
      this.ctrlKey, this.altKey, this.shiftKey, this.buttonDown, this.delta);
    e._stageX = this._stageX;
    e._stageY = this._stageY;
    return e;
  }

  override toString(): string {
    return this.formatToString("MouseEvent", "type", "bubbles", "cancelable", "eventPhase", "localX", "localY",
      "stageX", "stageY", "relatedObject", "ctrlKey", "altKey", "shiftKey", "buttonDown", "delta");
  }
}
