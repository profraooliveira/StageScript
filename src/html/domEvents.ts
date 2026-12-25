/** Ponte entre eventos nativos do DOM e eventos AS3. Interno. */
import { Event } from "../events/Event";
import { MouseEvent } from "../events/MouseEvent";
import { KeyboardEvent } from "../events/KeyboardEvent";
import { FocusEvent } from "../events/FocusEvent";
import { IOErrorEvent } from "../events/IOErrorEvent";
import { HtmlEvent } from "./HtmlEvent";
import { wrap } from "./registry";
import type { HtmlObject } from "./HtmlObject";

const MOUSE: Record<string, string> = {
  click: "click", doubleClick: "dblclick", mouseDown: "mousedown", mouseUp: "mouseup", mouseMove: "mousemove",
  mouseOver: "mouseover", mouseOut: "mouseout", rollOver: "mouseenter", rollOut: "mouseleave", mouseWheel: "wheel",
  rightClick: "contextmenu", contextMenu: "contextmenu",
};
const KEY: Record<string, string> = { keyDown: "keydown", keyUp: "keyup" };
const FOCUS: Record<string, string> = { focusIn: "focusin", focusOut: "focusout" };
const OTHER: Record<string, string[]> = {
  change: ["input", "change"], complete: ["load", "loadeddata"], ioError: ["error"], soundComplete: ["ended"],
};
const BUBBLES: Record<string, boolean> = { change: true, complete: false, ioError: false, soundComplete: false, resize: false };
/** Tipos gerados pelo próprio runtime: nunca instalam listener nativo. */
const INTERNAL = new Set(["enterFrame", "exitFrame", "render", "addedToStage", "removedFromStage", "added", "removed"]);

/** O próprio nome do tipo sempre é ouvido, para eventos de bibliotecas com qualquer nome. */
export function domTypesFor(type: string): string[] {
  if (INTERNAL.has(type)) return [];
  const mapped = MOUSE[type] ?? KEY[type] ?? FOCUS[type];
  return [...new Set([...(mapped ? [mapped] : (OTHER[type] ?? [])), type])];
}

function isTextControl(el: any): boolean {
  if (el.localName === "textarea") return true;
  return el.localName === "input" && !/^(checkbox|radio|button|submit|reset|file|range|color|image)$/.test(el.type);
}

/** Evita duplicar: controle de texto usa "input" (como o TextField), os demais usam "change". */
function accepts(type: string, domType: string, el: any): boolean {
  if (type === "change") return domType === (isTextControl(el) ? "input" : "change");
  if (type === "complete" && domType !== type) return domType === (/^(video|audio)$/.test(el.localName) ? "loadeddata" : "load");
  return true;
}

/** Cada par (evento nativo, tipo AS3) entra no fluxo AS3 uma única vez: pelo listener mais externo. */
const handled = new WeakMap<object, Map<string, Function>>();

export function createHandler(owner: HtmlObject, type: string, domType: string): (native: any) => void {
  const handler = (native: any): void => {
    const node = native.target;
    const doc = owner.element.ownerDocument;
    let target: HtmlObject = owner;
    if (node && node.nodeType && node !== doc && node !== doc.documentElement) {
      const element = node.nodeType === 1 ? node : node.parentElement;
      if (element) target = wrap(element);
    }
    if (!accepts(type, domType, target.element)) return;
    let marks = handled.get(native);
    if (!marks) handled.set(native, (marks = new Map()));
    const first = marks.get(type);
    if (first && first !== handler) return;
    marks.set(type, handler);
    if (!target.dispatchEvent(translate(type, native, target))) native.preventDefault();
  };
  return handler;
}

function translate(type: string, native: any, target: HtmlObject): Event {
  const cancelable = !!native.cancelable;
  const related = native.relatedTarget?.nodeType === 1 ? wrap(native.relatedTarget) : null;
  const bubbles = BUBBLES[type] ?? !!native.bubbles;
  let event: Event;
  if (type in MOUSE) {
    const view: any = target.element.ownerDocument.defaultView;
    const pageX = (native.clientX ?? 0) + (view?.scrollX ?? 0);
    const pageY = (native.clientY ?? 0) + (view?.scrollY ?? 0);
    const local = target.globalToLocal({ x: pageX, y: pageY });
    // Flash: positivo = rolar para cima, em "linhas".
    const lines = -(native.deltaY ?? 0) / (native.deltaMode ? 1 : 40);
    const delta = lines ? Math.sign(lines) * Math.max(1, Math.round(Math.abs(lines))) : 0;
    const mouse = new MouseEvent(type, type !== "rollOver" && type !== "rollOut", cancelable, local.x, local.y, related,
      !!native.ctrlKey, !!native.altKey, !!native.shiftKey, ((native.buttons ?? 0) & 1) === 1, delta);
    mouse.stageX = pageX;
    mouse.stageY = pageY;
    event = mouse;
  } else if (type in KEY) {
    const keyCode = native.keyCode ?? 0;
    const charCode = native.key?.length === 1 ? native.key.charCodeAt(0) : keyCode;
    event = new KeyboardEvent(type, true, cancelable, charCode, keyCode, native.location ?? 0,
      !!native.ctrlKey, !!native.altKey, !!native.shiftKey);
  } else if (type in FOCUS) {
    event = new FocusEvent(type, true, cancelable, related, !!native.shiftKey);
  } else if (type === IOErrorEvent.IO_ERROR) {
    event = new IOErrorEvent(type, false, cancelable);
  } else {
    event = new HtmlEvent(type, bubbles, cancelable);
  }
  (event as any).nativeEvent = native;
  (event as any).detail = native.detail ?? null;
  return event;
}
