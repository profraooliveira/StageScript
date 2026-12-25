/** EXPERIMENTAL: classes `.sts` que SÃO componentes React. */
import * as React from "react";
import { Event, EventDispatcher } from "stagescript";

interface Fields {
  props: string[];
  state: string[];
}

/**
 * Base de um componente escrito como classe AS3. No `.sts`:
 *
 * - campos `public` são props (recebem os valores do React a cada render);
 * - os demais campos são estado: atribuir (`=`, `+=`, `++`) re-renderiza, em lote, por microtask;
 * - `ADDED_TO_STAGE` depois de montar, `REMOVED_FROM_STAGE` ao desmontar;
 * - `override public function render()` devolve a marcação.
 *
 * Mutação profunda (`lista.push(x)`) não é detectada: chame `invalidate()`. Só cliente.
 * Os campos vêm do compilador (`__stsFields`); uma subclasse escrita em `.ts` não os tem.
 */
export class Component extends React.Component<any> {
  /** @internal */ static __stsFields?: Fields;

  /** @internal */ __events: EventDispatcher = new EventDispatcher(this);
  /** @internal */ __defaults: Map<string, unknown> | null = null;
  /** @internal */ __mounted = false;
  /** @internal */ __rendering = false;
  /** @internal */ __dirty = false;
  /** @internal */ __queued = false;

  constructor(props?: any) {
    super(props);
    // o `render` da subclasse passa antes pela preparação das props e do estado
    const render = (new.target.prototype as Component).render;
    (this as any).render = () => this.__render(render);
  }

  /** Declarado aqui para o `override` do `.sts` valer mesmo sem os tipos do React instalados. */
  override render(): any {
    throw new Error(`${this.constructor.name}: declare \`override public function render()\`.`);
  }

  /** @internal */
  __fields(): Fields {
    const props: string[] = [];
    const state: string[] = [];
    for (let c: any = this.constructor; c && c !== Component; c = Object.getPrototypeOf(c)) {
      if (!Object.prototype.hasOwnProperty.call(c, "__stsFields")) continue;
      props.push(...c.__stsFields.props);
      state.push(...c.__stsFields.state);
    }
    return { props, state };
  }

  /** @internal No primeiro render os campos já existem: estado vira par get/set que agenda render. */
  __prepare(props: string[], state: string[]): Map<string, unknown> {
    const self = this as any;
    for (const name of state) {
      let value = self[name];
      Object.defineProperty(this, name, {
        configurable: true,
        enumerable: true,
        get: () => value,
        set: (next: unknown) => {
          if (Object.is(value, next)) return;
          value = next;
          this.__schedule();
        },
      });
    }
    return new Map(props.map((name) => [name, self[name]]));
  }

  /** @internal */
  __render(render: () => React.ReactNode): React.ReactNode {
    const { props, state } = this.__fields();
    const defaults = (this.__defaults ??= this.__prepare(props, state));
    this.__rendering = true;
    this.__dirty = false;
    try {
      const given = this.props as Record<string, unknown>;
      for (const name of props) (this as any)[name] = given[name] !== undefined ? given[name] : defaults.get(name);
      return render.call(this);
    } finally {
      this.__rendering = false;
    }
  }

  /** @internal Atribuições durante o render não agendam outro. */
  __schedule(): void {
    if (this.__rendering) return;
    this.__dirty = true;
    if (!this.__mounted || this.__queued) return;
    this.__queued = true;
    queueMicrotask(() => {
      this.__queued = false;
      if (this.__mounted && this.__dirty) this.forceUpdate();
    });
  }

  /** Pede um render depois de uma mutação que não é uma atribuição (`array.push`, `obj.campo = x`). */
  invalidate(): void {
    this.__schedule();
  }

  /** Sobrescreva para agir depois de cada render; `prevProps` é `null` logo após montar. */
  protected update(_prevProps: any): void {}

  override componentDidMount(): void {
    this.__mounted = true;
    this.dispatchEvent(new Event(Event.ADDED_TO_STAGE));
    this.update(null);
    if (this.__dirty) this.__schedule();
  }

  override componentDidUpdate(prevProps: any): void {
    this.update(prevProps);
  }

  override componentWillUnmount(): void {
    this.__mounted = false;
    this.dispatchEvent(new Event(Event.REMOVED_FROM_STAGE));
  }

  addEventListener(type: string, listener: (event: any) => void, useCapture = false, priority = 0): void {
    this.__events.addEventListener(type, listener, useCapture, priority);
  }

  removeEventListener(type: string, listener: (event: any) => void, useCapture = false): void {
    this.__events.removeEventListener(type, listener, useCapture);
  }

  hasEventListener(type: string): boolean {
    return this.__events.hasEventListener(type);
  }

  willTrigger(type: string): boolean {
    return this.__events.willTrigger(type);
  }

  dispatchEvent(event: Event): boolean {
    return this.__events.dispatchEvent(event);
  }
}
