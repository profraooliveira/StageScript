import type { IEventDispatcher } from "./IEventDispatcher";

export class Event {
  static readonly ACTIVATE = "activate";
  static readonly ADDED = "added";
  static readonly ADDED_TO_STAGE = "addedToStage";
  static readonly CANCEL = "cancel";
  static readonly CHANGE = "change";
  static readonly CLEAR = "clear";
  static readonly CLOSE = "close";
  static readonly COMPLETE = "complete";
  static readonly CONNECT = "connect";
  static readonly CONTEXT3D_CREATE = "context3DCreate";
  static readonly COPY = "copy";
  static readonly CUT = "cut";
  static readonly DEACTIVATE = "deactivate";
  static readonly ENTER_FRAME = "enterFrame";
  static readonly EXIT_FRAME = "exitFrame";
  static readonly FRAME_CONSTRUCTED = "frameConstructed";
  static readonly FULLSCREEN = "fullScreen";
  static readonly ID3 = "id3";
  static readonly INIT = "init";
  static readonly MOUSE_LEAVE = "mouseLeave";
  static readonly OPEN = "open";
  static readonly PASTE = "paste";
  static readonly REMOVED = "removed";
  static readonly REMOVED_FROM_STAGE = "removedFromStage";
  static readonly RENDER = "render";
  static readonly RESIZE = "resize";
  static readonly SCROLL = "scroll";
  static readonly SELECT = "select";
  static readonly SELECT_ALL = "selectAll";
  static readonly SOUND_COMPLETE = "soundComplete";
  static readonly TAB_CHILDREN_CHANGE = "tabChildrenChange";
  static readonly TAB_ENABLED_CHANGE = "tabEnabledChange";
  static readonly TAB_INDEX_CHANGE = "tabIndexChange";
  static readonly TEXTURE_READY = "textureReady";
  static readonly UNLOAD = "unload";

  readonly type: string;
  readonly bubbles: boolean;
  readonly cancelable: boolean;

  /** @internal */ _target: any = null;
  /** @internal */ _currentTarget: IEventDispatcher | any = null;
  /** @internal */ _eventPhase = 2;
  /** @internal */ _stopped = false;
  /** @internal */ _immediateStopped = false;
  /** @internal */ _defaultPrevented = false;

  constructor(type: string, bubbles = false, cancelable = false) {
    this.type = type;
    this.bubbles = bubbles;
    this.cancelable = cancelable;
  }

  get target(): any { return this._target; }
  get currentTarget(): any { return this._currentTarget; }
  get eventPhase(): number { return this._eventPhase; }

  stopPropagation(): void { this._stopped = true; }

  stopImmediatePropagation(): void {
    this._stopped = true;
    this._immediateStopped = true;
  }

  preventDefault(): void {
    if (this.cancelable) this._defaultPrevented = true;
  }

  isDefaultPrevented(): boolean { return this._defaultPrevented; }

  clone(): Event {
    return new Event(this.type, this.bubbles, this.cancelable);
  }

  formatToString(className: string, ...args: string[]): string {
    const parts = args.map((name) => {
      const value = (this as any)[name];
      return `${name}=${typeof value === "string" ? `"${value}"` : String(value)}`;
    });
    return `[${[className, ...parts].join(" ")}]`;
  }

  toString(): string {
    return this.formatToString("Event", "type", "bubbles", "cancelable", "eventPhase");
  }
}
