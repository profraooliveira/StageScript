import { Event } from "../events/Event";
import { EventDispatcher } from "../events/EventDispatcher";
import { Point } from "../geom/Point";
import { Rectangle } from "../geom/Rectangle";
import { bindUp, classes, guard, syncTree, tagNameFor, takeTarget, wrap, wrappers } from "./registry";
import { createHandler, domTypesFor } from "./domEvents";
import { watchFrames } from "./frameLoop";
import { layoutSize, linearOf, multiply, readAngle, readPair, type Matrix2 } from "./css";
import type { HtmlDocument } from "./HtmlDocument";

const watched = new WeakSet<Document>();
const pointers = new WeakMap<Document, { x: number; y: number }>();

/** Observa a árvore (REMOVED_FROM_STAGE etc.) e a posição do ponteiro, uma vez por documento. */
function watchDocument(doc: Document): void {
  const view: any = doc.defaultView;
  if (watched.has(doc) || !view || !doc.documentElement) return;
  watched.add(doc);
  doc.addEventListener("mousemove", (e: any) => {
    pointers.set(doc, { x: e.clientX + view.scrollX, y: e.clientY + view.scrollY });
  }, { capture: true, passive: true });
  new view.MutationObserver((records: MutationRecord[]) => {
    for (const record of records) {
      for (const node of [...Array.from(record.removedNodes), ...Array.from(record.addedNodes)]) {
        if (node.nodeType === 1) syncTree(node as Element);
      }
      if (record.addedNodes.length) bindUp(record.target as Element);
    }
  }).observe(doc.documentElement, { childList: true, subtree: true });
}

/**
 * Base dos objetos da página: um `Element` com API de DisplayObject.
 *
 * Instâncias nomeadas: toda propriedade própria declarada na classe (sem prefixo `_`) que esteja
 * `null`/`undefined` recebe o wrapper do primeiro descendente (busca em largura) com `id` ou `sts-name`
 * igual ao nome. Os campos só existem depois do construtor, por isso use-os a partir de ADDED_TO_STAGE
 * (dentro do construtor `stage` é `null`, como no idioma `if (stage) init(); else addEventListener(...)`).
 */
export class HtmlObject extends EventDispatcher {
  readonly element!: HTMLElement;
  /** @internal */ _built = false;
  /** @internal */ _onStage = false;
  /** @internal */ _leaving = false;
  /** @internal */ _native = new Map<string, () => void>();

  constructor(element?: Element | null) {
    super();
    element ??= takeTarget();
    if (!element) {
      if (typeof document === "undefined") throw new Error("Não há documento para criar o elemento.");
      element = tagNameFor(new.target) === "body" ? document.body : document.createElement(tagNameFor(new.target));
    }
    this.element = element as HTMLElement;
    // construção explícita sobre um elemento já embrulhado: a mais recente vence
    wrappers.get(element)?._dispose();
    wrappers.set(element, this);
    watchDocument(element.ownerDocument);
    queueMicrotask(() => {
      if (this._built || wrappers.get(this.element) !== this) return;
      this._built = true;
      this._sync();
    });
  }

  // ---- ciclo de vida

  /** @internal */
  _bind(): void {
    const self = this as any;
    const names = new Set(Object.keys(this).filter((k) => k[0] !== "_" && self[k] == null));
    const queue = names.size ? Array.from(this.element.children) : [];
    for (let i = 0; i < queue.length && names.size; i++) {
      const child = queue[i]!;
      for (const name of [child.id, child.getAttribute("sts-name")]) {
        if (name && names.delete(name)) self[name] = wrap(child);
      }
      queue.push(...Array.from(child.children));
    }
  }

  /** @internal */
  _sync(): void {
    if (!this.element.isConnected) return this._leave();
    this._bind();
    if (this._onStage) return;
    this._onStage = true;
    this.dispatchEvent(new Event(Event.ADDED_TO_STAGE));
  }

  /** @internal */
  _leave(): void {
    if (!this._onStage) return;
    this._onStage = false;
    this._leaving = true;
    try {
      this.dispatchEvent(new Event(Event.REMOVED_FROM_STAGE));
    } finally {
      this._leaving = false;
    }
  }

  /** @internal */
  _dispose(): void {
    for (const remove of this._native.values()) remove();
    this._native.clear();
    watchFrames(this, false);
  }

  // ---- eventos

  override addEventListener(type: string, listener: (event: any) => void, useCapture = false, priority = 0, useWeakReference = false): void {
    super.addEventListener(type, listener, useCapture, priority, useWeakReference);
    if (type === Event.ENTER_FRAME) watchFrames(this, true);
    else if (!this._native.has(type)) this._listenNative(type);
  }

  override removeEventListener(type: string, listener: (event: any) => void, useCapture = false): void {
    super.removeEventListener(type, listener, useCapture);
    if (this.hasEventListener(type)) return;
    if (type === Event.ENTER_FRAME) watchFrames(this, false);
    this._native.get(type)?.();
    this._native.delete(type);
  }

  private _listenNative(type: string): void {
    const doc = this.element.ownerDocument;
    // o "palco" (body) ouve no documento, para pegar a página inteira; resize/scroll vêm da janela
    const isStage = this.element === doc.body;
    const source: EventTarget = !isStage ? this.element : type === Event.RESIZE ? (doc.defaultView ?? doc) : doc;
    const removers = domTypesFor(type).map((domType) => {
      const handler = createHandler(this, type, domType);
      source.addEventListener(domType, handler, true);
      return () => source.removeEventListener(domType, handler, true);
    });
    if (removers.length) this._native.set(type, () => removers.forEach((remove) => remove()));
  }

  // ---- lista de exibição (árvore do DOM; só elementos)

  get parent(): HtmlObject | null {
    const element = this.element;
    if (element === element.ownerDocument.body) return null;
    return element.parentElement ? wrap(element.parentElement) : null;
  }

  get stage(): HtmlDocument | null {
    const element = this.element;
    if (!this._built || !(element.isConnected || this._leaving)) return null;
    return wrap(element.ownerDocument.body) as HtmlDocument;
  }

  get root(): HtmlDocument | null {
    return this.stage;
  }

  get numChildren(): number {
    return this.element.children.length;
  }

  addChild<T extends HtmlObject>(child: T): T {
    const isChild = child?.element.parentElement === this.element;
    return this.addChildAt(child, this.numChildren - (isChild ? 1 : 0));
  }

  addChildAt<T extends HtmlObject>(child: T, index: number): T {
    if (!child) throw new TypeError("O parâmetro child não pode ser nulo.");
    if (child.element === this.element) throw new Error("Um objeto não pode ser adicionado como filho de si mesmo.");
    if (child.element.contains(this.element)) throw new Error("Um objeto não pode receber um ancestral como filho.");
    const isChild = child.element.parentElement === this.element;
    this._checkIndex(index, this.numChildren - (isChild ? 1 : 0));
    guard.check?.(this.element, child.element);
    if (!isChild && child.element.parentElement) child.parent!.removeChild(child);
    const others = Array.from(this.element.children).filter((el) => el !== child.element);
    this.element.insertBefore(child.element, others[index] ?? null);
    syncTree(child.element);
    bindUp(this.element);
    return child;
  }

  removeChild<T extends HtmlObject>(child: T): T {
    this._assertChild(child);
    guard.check?.(this.element, child.element);
    // como no Flash, REMOVED_FROM_STAGE sai antes da remoção
    for (const node of [child.element, ...Array.from(child.element.querySelectorAll("*"))]) wrappers.get(node)?._leave();
    child.element.remove();
    return child;
  }

  removeChildAt(index: number): HtmlObject {
    return this.removeChild(this.getChildAt(index));
  }

  removeChildren(beginIndex = 0, endIndex = 0x7fffffff): void {
    const all = Array.from(this.element.children);
    const end = endIndex === 0x7fffffff ? all.length - 1 : endIndex;
    if (beginIndex === 0 && !all.length) return;
    this._checkIndex(beginIndex, end);
    this._checkIndex(end, all.length - 1);
    for (const el of all.slice(beginIndex, end + 1)) this.removeChild(wrap(el));
  }

  getChildAt(index: number): HtmlObject {
    this._checkIndex(index, this.numChildren - 1);
    return wrap(this.element.children[index]!);
  }

  getChildByName(name: string): HtmlObject | null {
    const found = Array.from(this.element.children).find((el) => el.id === name || el.getAttribute("sts-name") === name);
    return found ? wrap(found) : null;
  }

  getChildIndex(child: HtmlObject): number {
    this._assertChild(child);
    return Array.from(this.element.children).indexOf(child.element);
  }

  setChildIndex(child: HtmlObject, index: number): void {
    this._assertChild(child);
    this.addChildAt(child, index);
  }

  swapChildren(child1: HtmlObject, child2: HtmlObject): void {
    const i = this.getChildIndex(child1);
    const j = this.getChildIndex(child2);
    this.setChildIndex(child1, j);
    this.setChildIndex(child2, i);
  }

  swapChildrenAt(index1: number, index2: number): void {
    this.swapChildren(this.getChildAt(index1), this.getChildAt(index2));
  }

  contains(child: HtmlObject): boolean {
    return !!child && this.element.contains(child.element);
  }

  querySelector<T extends HtmlObject = HtmlObject>(selector: string): T | null {
    const found = this.element.querySelector(selector);
    return found ? (wrap(found) as T) : null;
  }

  querySelectorAll<T extends HtmlObject = HtmlObject>(selector: string): T[] {
    return Array.from(this.element.querySelectorAll(selector), (el) => wrap(el) as T);
  }

  private _checkIndex(index: number, max: number): void {
    if (!(index >= 0 && index <= max)) throw new RangeError("O índice fornecido está fora dos limites.");
  }

  private _assertChild(child: HtmlObject): void {
    if (!child) throw new TypeError("O parâmetro child não pode ser nulo.");
    if (child.element.parentElement !== this.element) throw new Error("O objeto fornecido deve ser filho do chamador.");
  }

  // ---- posição e aparência: translate/rotate/scale não destroem o `transform` existente

  get x(): number { return readPair(this.element.style.translate, 0, false)[0]; }
  set x(value: number) { this._translate(value, this.y); }
  get y(): number { return readPair(this.element.style.translate, 0, false)[1]; }
  set y(value: number) { this._translate(this.x, value); }

  private _translate(x: number, y: number): void {
    this.element.style.translate = x || y ? `${x}px ${y}px` : "";
  }

  get rotation(): number { return readAngle(this.element.style.rotate); }
  set rotation(value: number) {
    let angle = value % 360;
    if (angle > 180) angle -= 360;
    else if (angle < -180) angle += 360;
    this._useRegistrationPoint();
    this.element.style.rotate = angle ? `${angle}deg` : "";
  }

  get scaleX(): number { return readPair(this.element.style.scale, 1, true)[0]; }
  set scaleX(value: number) { this._scale(value, this.scaleY); }
  get scaleY(): number { return readPair(this.element.style.scale, 1, true)[1]; }
  set scaleY(value: number) { this._scale(this.scaleX, value); }

  private _scale(x: number, y: number): void {
    this._useRegistrationPoint();
    this.element.style.scale = x === 1 && y === 1 ? "" : `${x} ${y}`;
  }

  /** No Flash gira/escala em torno de (0,0); só aplica se a página não definiu nada inline. */
  private _useRegistrationPoint(): void {
    const style = this.element.style;
    if (!style.transformOrigin && !style.transform) style.transformOrigin = "0 0";
  }

  get width(): number {
    const [w, h] = layoutSize(this.element);
    const m = linearOf(this.element);
    return Math.abs(m[0] * w) + Math.abs(m[2] * h);
  }
  set width(value: number) { this.element.style.width = `${value / (Math.abs(this.scaleX) || 1)}px`; }

  get height(): number {
    const [w, h] = layoutSize(this.element);
    const m = linearOf(this.element);
    return Math.abs(m[1] * w) + Math.abs(m[3] * h);
  }
  set height(value: number) { this.element.style.height = `${value / (Math.abs(this.scaleY) || 1)}px`; }

  get alpha(): number {
    const value = this.element.style.opacity || this._computed("opacity");
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : 1;
  }
  set alpha(value: number) { this.element.style.opacity = String(value); }

  /** `visibility` (e não `display`): o objeto some sem mover os vizinhos. */
  get visible(): boolean {
    const style = this.element.style;
    if (style.visibility === "hidden" || style.display === "none" || this.element.hasAttribute("hidden")) return false;
    return !!style.display || this._computed("display") !== "none";
  }
  set visible(value: boolean) {
    const style = this.element.style;
    if (!value) {
      style.visibility = "hidden";
      return;
    }
    style.visibility = "";
    if (style.display === "none") style.display = "";
    this.element.removeAttribute("hidden");
    if (this._computed("display") === "none") style.display = "revert";
    if (this._computed("visibility") === "hidden") style.visibility = "visible";
  }

  private _computed(property: string): string {
    const view = this.element.ownerDocument.defaultView;
    return view && this.element.isConnected ? view.getComputedStyle(this.element).getPropertyValue(property) : "";
  }

  get mouseEnabled(): boolean { return this.element.style.pointerEvents !== "none"; }
  set mouseEnabled(value: boolean) { this.element.style.pointerEvents = value ? "" : "none"; }

  // ---- geometria (considera translate/rotate/scale inline; `transform` do CSS não entra na matriz)

  /** @internal Origem global do espaço local e parte linear acumulada. */
  _frame(): { x: number; y: number; m: Matrix2 } {
    const element = this.element;
    if (element === element.ownerDocument.body) return { x: 0, y: 0, m: [1, 0, 0, 1] };
    let m = linearOf(element);
    for (let node = element.parentElement; node; node = node.parentElement) m = multiply(linearOf(node), m);
    const [w, h] = layoutSize(element);
    const view = element.ownerDocument.defaultView;
    const rect = element.getBoundingClientRect();
    return {
      x: rect.left + (view?.scrollX ?? 0) - Math.min(0, m[0] * w) - Math.min(0, m[2] * h),
      y: rect.top + (view?.scrollY ?? 0) - Math.min(0, m[1] * w) - Math.min(0, m[3] * h),
      m,
    };
  }

  localToGlobal(point: { x: number; y: number }): Point {
    const { x, y, m } = this._frame();
    return new Point(x + m[0] * point.x + m[2] * point.y, y + m[1] * point.x + m[3] * point.y);
  }

  globalToLocal(point: { x: number; y: number }): Point {
    const { x, y, m } = this._frame();
    const det = m[0] * m[3] - m[1] * m[2];
    if (!det) return new Point(0, 0);
    const dx = point.x - x;
    const dy = point.y - y;
    return new Point((m[3] * dx - m[2] * dy) / det, (m[0] * dy - m[1] * dx) / det);
  }

  get mouseX(): number { return this._mouse().x; }
  get mouseY(): number { return this._mouse().y; }

  private _mouse(): Point {
    return this.globalToLocal(pointers.get(this.element.ownerDocument) ?? { x: 0, y: 0 });
  }

  getBounds(targetCoordinateSpace?: HtmlObject | null): Rectangle {
    const [w, h] = layoutSize(this.element);
    const corners = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => {
      const global = this.localToGlobal({ x: x!, y: y! });
      return targetCoordinateSpace ? targetCoordinateSpace.globalToLocal(global) : global;
    });
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return new Rectangle(left, top, Math.max(...xs) - left, Math.max(...ys) - top);
  }

  getRect(targetCoordinateSpace?: HtmlObject | null): Rectangle {
    return this.getBounds(targetCoordinateSpace);
  }

  hitTestPoint(x: number, y: number, shapeFlag = false): boolean {
    if (!shapeFlag) return this.getBounds().contains(x, y);
    const local = this.globalToLocal({ x, y });
    const [w, h] = layoutSize(this.element);
    return new Rectangle(0, 0, w, h).contains(local.x, local.y);
  }

  hitTestObject(other: HtmlObject): boolean {
    return this.getBounds().intersects(other.getBounds());
  }

  // ---- próprio do HTML

  get name(): string { return this.element.id || this.element.getAttribute("sts-name") || ""; }
  set name(value: string) { this.element.id = value; }

  get style(): CSSStyleDeclaration { return this.element.style; }

  get className(): string { return this.element.getAttribute("class") ?? ""; }
  set className(value: string) { this.element.setAttribute("class", value); }
  addClass(...names: string[]): void { this.element.classList.add(...names); }
  removeClass(...names: string[]): void { this.element.classList.remove(...names); }
  hasClass(name: string): boolean { return this.element.classList.contains(name); }
  toggleClass(name: string, force?: boolean): boolean { return this.element.classList.toggle(name, force); }

  getAttribute(name: string): string | null { return this.element.getAttribute(name); }
  setAttribute(name: string, value: unknown): void { this.element.setAttribute(name, String(value)); }
  removeAttribute(name: string): void { this.element.removeAttribute(name); }

  get text(): string { return this.element.textContent ?? ""; }
  set text(value: string) {
    guard.check?.(this.element, null);
    this.element.textContent = value;
  }

  get htmlText(): string { return this.element.innerHTML; }
  set htmlText(value: string) {
    guard.check?.(this.element, null);
    this.element.innerHTML = value;
    bindUp(this.element);
  }

  get data(): DOMStringMap { return this.element.dataset; }

  override toString(): string { return `[object ${this.constructor.name}]`; }
}

classes.object = HtmlObject;
