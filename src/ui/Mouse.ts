import { MouseCursor } from "./MouseCursor";

const CSS: Record<string, string> = {
  [MouseCursor.AUTO]: "auto",
  [MouseCursor.ARROW]: "default",
  [MouseCursor.BUTTON]: "pointer",
  [MouseCursor.HAND]: "grab",
  [MouseCursor.IBEAM]: "text",
};

export class Mouse {
  private static _hidden = false;
  private static _cursor: string = MouseCursor.AUTO;

  static readonly supportsCursor = true;
  static readonly supportsNativeCursor = false;

  static hide(): void { Mouse._hidden = true; Mouse._apply(); }
  static show(): void { Mouse._hidden = false; Mouse._apply(); }

  static get cursor(): string { return Mouse._cursor; }
  static set cursor(value: string) {
    if (!Object.hasOwn(CSS, value)) throw new TypeError(`Cursor inválido: ${value}`);
    Mouse._cursor = value;
    Mouse._apply();
  }

  /** @internal Valor CSS que o Stage deve usar no canvas; null quando não há nada forçado. */
  static get _cssOverride(): string | null {
    if (Mouse._hidden) return "none";
    return Mouse._cursor === MouseCursor.AUTO ? null : CSS[Mouse._cursor]!;
  }

  private static _apply(): void {
    if (typeof document !== "undefined" && document.body) document.body.style.cursor = Mouse._cssOverride ?? "";
  }
}
