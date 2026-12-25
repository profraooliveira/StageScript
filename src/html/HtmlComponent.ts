import { HtmlObject } from "./HtmlObject";
import { classes } from "./registry";

/** Custom elements e widgets de bibliotecas de UI (padrão para toda tag com hífen). */
export class HtmlComponent<T extends Element = HTMLElement> extends HtmlObject {
  /** @internal */ _definition: Promise<this> | null = null;

  /** O elemento com o tipo da biblioteca. */
  get native(): T { return this.element as unknown as T; }

  /** Resolve quando o custom element estiver definido (e este nó atualizado). */
  get ready(): Promise<this> {
    if (this._definition) return this._definition;
    const registry = this.element.ownerDocument.defaultView?.customElements;
    const tag = this.element.localName;
    if (!registry || !tag.includes("-")) return (this._definition = Promise.resolve(this));
    return (this._definition = registry.whenDefined(tag).then(() => {
      registry.upgrade?.(this.element);
      return this;
    }));
  }

  call<R = any>(method: (keyof T & string) | (string & {}), ...args: unknown[]): R {
    const fn = (this.element as any)[method];
    if (typeof fn !== "function") throw new TypeError(`${method} não é uma função de <${this.element.localName}>.`);
    return fn.apply(this.element, args);
  }

  get<R = any>(prop: (keyof T & string) | (string & {})): R {
    return (this.element as any)[prop];
  }

  set(prop: (keyof T & string) | (string & {}), value: unknown): void {
    (this.element as any)[prop] = value;
  }
}

classes.component = HtmlComponent;
