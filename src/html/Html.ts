/** Registro e fábrica do pacote `stagescript.html.*`. */
import { registerClass, _findClass } from "../utils/registerClass";
import { HtmlAudio } from "./HtmlAudio";
import { HtmlButton } from "./HtmlButton";
import { HtmlCanvas } from "./HtmlCanvas";
import { HtmlComponent } from "./HtmlComponent";
import { HtmlDocument } from "./HtmlDocument";
import { HtmlForm } from "./HtmlForm";
import { HtmlImage } from "./HtmlImage";
import { HtmlInput } from "./HtmlInput";
import { HtmlLink } from "./HtmlLink";
import { HtmlList } from "./HtmlList";
import { HtmlMovieClip } from "./HtmlMovieClip";
import { HtmlObject } from "./HtmlObject";
import { HtmlSelect } from "./HtmlSelect";
import { HtmlSprite } from "./HtmlSprite";
import { HtmlStage } from "./HtmlStage";
import { HtmlText } from "./HtmlText";
import { HtmlVideo } from "./HtmlVideo";
import { HtmlEvent } from "./HtmlEvent";
import {
  batch, construct, defaultMappings, mappingFor, selectorMappings, tagMappings, wrap, wrappers, type HtmlClass,
} from "./registry";

const DEFAULTS: [HtmlClass, string][] = [
  [HtmlSprite, "div section article main nav header footer aside span"],
  [HtmlDocument, "body"],
  [HtmlImage, "img"],
  [HtmlButton, "button"],
  [HtmlInput, "input textarea"],
  [HtmlSelect, "select"],
  [HtmlForm, "form"],
  [HtmlLink, "a"],
  [HtmlText, "p h1 h2 h3 h4 h5 h6 label li"],
  [HtmlList, "ul ol"],
  [HtmlVideo, "video"],
  [HtmlAudio, "audio"],
  [HtmlCanvas, "canvas"],
  [HtmlStage, "html-stage"],
  [HtmlMovieClip, "sts-movieclip"],
];
for (const [cls, tags] of DEFAULTS) for (const tag of tags.split(" ")) defaultMappings.set(tag, cls);

for (const [name, cls] of Object.entries({
  HtmlObject, HtmlSprite, HtmlDocument, HtmlImage, HtmlButton, HtmlInput, HtmlSelect, HtmlForm, HtmlLink,
  HtmlText, HtmlList, HtmlVideo, HtmlAudio, HtmlCanvas, HtmlStage, HtmlComponent, HtmlEvent, HtmlMovieClip,
})) registerClass(`html.${name}`, cls);

const TAG = /^[a-z][a-z0-9-]*$/i;

/** Divide nas vírgulas de nível zero. */
function splitList(selector: string): string[] {
  const parts: string[] = [];
  let level = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i]!;
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") level++;
    else if (c === ")" || c === "]") level--;
    else if (c === "," && !level) {
      parts.push(selector.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(selector.slice(start).trim());
  return parts;
}

/** Especificidade CSS: ids·10000 + (classes, atributos, pseudo-classes)·100 + tipos. */
function specificity(selector: string): number {
  let total = 0;
  let rest = selector.replace(/"[^"]*"|'[^']*'/g, "").replace(/\[[^\]]*\]/g, () => ((total += 100), " "));
  // :not/:is/:has valem o argumento mais específico; :where vale zero
  rest = rest.replace(/:(not|is|has|where)\(((?:[^()]|\([^()]*\))*)\)/g, (_, name, args) => {
    if (name !== "where") total += Math.max(...splitList(args).map(specificity));
    return " ";
  });
  const count = (pattern: RegExp, weight: number): void => {
    rest = rest.replace(pattern, () => ((total += weight), " "));
  };
  count(/#[\w-]+/g, 10000);
  count(/::[\w-]+/g, 1);
  count(/\.[\w-]+|:[\w-]+(\([^)]*\))?/g, 100);
  count(/[a-z][\w-]*/gi, 1);
  return total;
}

function toElement(target: Element | HtmlObject): Element {
  return target instanceof HtmlObject ? target.element : target;
}

export const Html = {
  /**
   * Troca/estende o mapeamento. Seletores vencem tags; entre seletores vence o mais específico
   * (empate: o último). Vale para elementos embrulhados depois da chamada.
   */
  map(tagOrSelector: string, cls: HtmlClass): void {
    if (TAG.test(tagOrSelector)) {
      tagMappings.set(tagOrSelector.toLowerCase(), cls);
      return;
    }
    if (typeof document !== "undefined") document.createDocumentFragment().querySelector(tagOrSelector);
    Html.unmap(tagOrSelector);
    for (const selector of splitList(tagOrSelector)) selectorMappings.push({ selector, cls, specificity: specificity(selector) });
  },

  /** Desfaz um `map`, voltando ao padrão. */
  unmap(tagOrSelector: string): void {
    tagMappings.delete(tagOrSelector.toLowerCase());
    const parts = splitList(tagOrSelector);
    for (let i = selectorMappings.length - 1; i >= 0; i--) {
      if (parts.includes(selectorMappings[i]!.selector)) selectorMappings.splice(i, 1);
    }
  },

  mappingFor,

  /** Sempre o mesmo wrapper para o mesmo elemento, não importa quem o criou (HTML, React, Vue...). */
  wrap<T extends HtmlObject = HtmlObject>(element: Element): T {
    return wrap(element) as T;
  },

  get<T extends HtmlObject = HtmlObject>(selector: string): T | null {
    const found = typeof document !== "undefined" ? document.querySelector(selector) : null;
    return found ? (wrap(found) as T) : null;
  },

  all<T extends HtmlObject = HtmlObject>(selector: string): T[] {
    return typeof document !== "undefined" ? Array.from(document.querySelectorAll(selector), (el) => wrap(el) as T) : [];
  },

  get document(): HtmlDocument {
    if (typeof document === "undefined") throw new Error("Não há documento.");
    return wrap(document.body) as HtmlDocument;
  },

  create<T extends HtmlObject = HtmlObject>(type: HtmlClass<T> | string, props?: Record<string, unknown>): T {
    const wrapper = (typeof type === "string" ? wrap(document.createElement(type)) : construct(type)) as T;
    return props ? Object.assign(wrapper, props) : wrapper;
  },

  /**
   * Instancia as classes de todos os `sts-class` (e os `<sts-movieclip>`) em `root` (padrão: a página).
   * ADDED_TO_STAGE sai depois de tudo ligado, pais antes dos filhos.
   */
  attachAll(root?: Element | HtmlObject): HtmlObject[] {
    if (!root && typeof document === "undefined") return [];
    const scope: Element | Document = root ? toElement(root) : document;
    const elements = Array.from(scope.querySelectorAll("[sts-class], sts-movieclip"));
    if (root && (scope as Element).matches("[sts-class], sts-movieclip")) elements.unshift(scope as Element);
    const missing: string[] = [];
    const result = batch(() => elements.flatMap((element) => {
      const name = element.getAttribute("sts-class");
      if (name === null) return [wrap(element)];
      const cls = _findClass(name) as HtmlClass | undefined;
      if (!cls) {
        missing.push(name);
        return [];
      }
      if (!(cls.prototype instanceof HtmlObject) && cls !== HtmlObject) {
        throw new TypeError(`sts-class="${name}" não estende stagescript.html.HtmlObject.`);
      }
      const existing = wrappers.get(element);
      return [existing instanceof cls ? existing : construct(cls, element)];
    }));
    if (missing.length) throw new ReferenceError(`Classes de sts-class não registradas: ${missing.join(", ")}`);
    return result;
  },
};
