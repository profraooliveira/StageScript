/**
 * Núcleo interno (módulo folha, sem DOM no nível de módulo): identidade elemento ↔ wrapper,
 * mapeamentos tag/seletor → classe e construção em lote. A fachada pública é `Html`.
 */
import { _findClass } from "../utils/registerClass";
import type { HtmlObject } from "./HtmlObject";

export type HtmlClass<T extends HtmlObject = HtmlObject> = new (element?: any) => T;

const HTML_NS = "http://www.w3.org/1999/xhtml";

export const wrappers = new WeakMap<Element, HtmlObject>();
/** Tag usada por `new Classe()` para as classes do runtime (classes do usuário usam `static tagName`). */
export const defaultTags = new Map<Function, string>();
export const defaultMappings = new Map<string, HtmlClass>();
export const tagMappings = new Map<string, HtmlClass>();
export const selectorMappings: { selector: string; cls: HtmlClass; specificity: number }[] = [];
export const classes: { object?: HtmlClass; component?: HtmlClass } = {};

/**
 * Vigia das mutações da árvore (instalado por `stagescript/react` para a regra de posse).
 * `moved` é o nó que entra, sai ou muda de lugar; `null` quando o conteúdo de `container` é trocado.
 */
export const guard: { check?: (container: Element, moved: Element | null) => void } = {};

let depth = 0;
let target: Element | undefined;

/** Elemento a ligar na construção em curso (classes AS3 não repassam o argumento a `super()`). */
export function takeTarget(): Element | undefined {
  const element = target;
  target = undefined;
  return element;
}
let pending: HtmlObject[] = [];

export function tagNameFor(cls: Function): string {
  for (let c: any = cls; c && c !== Function.prototype; c = Object.getPrototypeOf(c)) {
    if (Object.prototype.hasOwnProperty.call(c, "tagName")) return c.tagName;
    const tag = defaultTags.get(c);
    if (tag) return tag;
  }
  return "div";
}

export function mappingFor(element: Element): HtmlClass {
  let best: (typeof selectorMappings)[number] | undefined;
  for (const m of selectorMappings) {
    if ((!best || m.specificity >= best.specificity) && element.matches(m.selector)) best = m;
  }
  if (best) return best.cls;
  const tag = element.localName;
  const html = element.namespaceURI === HTML_NS || element.namespaceURI === null;
  const mapped = html ? (tagMappings.get(tag) ?? defaultMappings.get(tag)) : undefined;
  return mapped ?? (html && tag.includes("-") ? classes.component : undefined) ?? classes.object!;
}

/** Agrupa construções: ADDED_TO_STAGE só sai quando a última termina, pais antes dos filhos. */
export function batch<T>(run: () => T): T {
  depth++;
  try {
    return run();
  } finally {
    if (--depth === 0) flush();
  }
}

function flush(): void {
  const list = pending.sort((a, b) => (a.element.compareDocumentPosition(b.element) & 4 ? -1 : 1));
  pending = [];
  for (const wrapper of list) {
    wrapper._built = true;
    wrapper._sync();
  }
}

export function construct<T extends HtmlObject>(cls: HtmlClass<T>, element?: Element): T {
  return batch(() => {
    target = element;
    let wrapper: T;
    try {
      wrapper = new cls(element);
    } catch (error) {
      if (element) wrappers.delete(element);
      throw error;
    } finally {
      target = undefined;
    }
    pending.push(wrapper);
    wrapper._bind();
    return wrapper;
  });
}

export function wrap(element: Element): HtmlObject {
  const existing = wrappers.get(element);
  if (existing) return existing;
  if (!element || element.nodeType !== 1) throw new TypeError("Html.wrap espera um Element.");
  const linked = element.getAttribute("sts-class");
  // classe ainda não registrada: usa o mapeamento; `attachAll` faz a troca depois.
  const cls = (linked ? (_findClass(linked) as HtmlClass | undefined) : undefined) ?? mappingFor(element);
  return construct(cls, element);
}

/** Aplica a `element` e descendentes já embrulhados os eventos de palco pendentes. */
export function syncTree(element: Element): void {
  for (const node of [element, ...Array.from(element.querySelectorAll("*"))]) {
    const wrapper = wrappers.get(node);
    if (!wrapper) continue;
    wrapper._built = true;
    wrapper._sync();
  }
}

/** Instâncias nomeadas que apareceram depois da construção. */
export function bindUp(element: Element | null): void {
  for (let node = element; node; node = node.parentElement) {
    const wrapper = wrappers.get(node);
    if (wrapper?._built) wrapper._bind();
  }
}
