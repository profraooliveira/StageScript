import { createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { HtmlEvent, HtmlSprite, __reactBridge, type Stage } from "stagescript";

export type ReactProps = Record<string, any>;

const EVENT_PROP = /^on[A-Z]/;

/**
 * Um componente React usado como objeto: `new ReactComponent(Lista, { itens })`.
 *
 * - cria um `div` próprio e monta o componente nele quando entra no palco; desmonta ao sair ou em `dispose()`;
 * - atribuir em `props` (ou `setProps`) re-renderiza, em lote, no próximo microtask;
 * - `addEventListener("onSelect", f)` passa ao componente uma prop `onSelect` (se você não definiu
 *   uma) que despacha o evento, com `detail` = lista dos argumentos do callback.
 */
export class ReactComponent extends HtmlSprite {
  /** @internal */ _component: ComponentType<any> | null;
  /** @internal */ _values: ReactProps = {};
  /** @internal */ _view: ReactProps | null = null;
  /** @internal */ _reactRoot: Root | null = null;
  /** @internal */ _queued = false;
  /** @internal */ _disposed = false;
  /** @internal */ _callbacks = new Map<string, (...args: any[]) => void>();

  constructor(component?: ComponentType<any> | Element | null, props?: ReactProps | null) {
    // `sts-class` e `new Subclasse()` sem argumentos: o primeiro argumento pode ser o elemento
    const element = typeof Element === "function" && component instanceof Element ? component : null;
    super(element);
    this._component = element ? null : ((component as ComponentType<any> | undefined) ?? null);
    Object.assign(this._values, props);
  }

  /** As props do componente; atribuir (`lista.props.itens = novos`) re-renderiza. */
  get props(): ReactProps {
    return (this._view ??= new Proxy({} as ReactProps, {
      get: (_, name) => this._values[name as string],
      set: (_, name, value) => {
        this._values[name as string] = value;
        this._schedule();
        return true;
      },
      deleteProperty: (_, name) => {
        delete this._values[name as string];
        this._schedule();
        return true;
      },
      has: (_, name) => name in this._values,
      ownKeys: () => Reflect.ownKeys(this._values),
      getOwnPropertyDescriptor: (_, name) =>
        name in this._values ? { value: this._values[name as string], writable: true, enumerable: true, configurable: true } : undefined,
    }));
  }

  set props(value: ReactProps) {
    this._values = { ...value };
    this._schedule();
  }

  /** Junta `partial` às props atuais. */
  setProps(partial: ReactProps): void {
    Object.assign(this._values, partial);
    this._schedule();
  }

  /**
   * Sobrepõe este componente a um palco canvas, com `x`/`y` medidos do canto do canvas
   * (em pixels CSS). O canvas precisa estar num nó que o React não controle: o do `StsStage` serve.
   */
  overlay(stage: Stage, x = 0, y = 0): this {
    const canvas = stage._canvas;
    const host = canvas?.parentElement;
    if (!canvas || !host) throw new Error("overlay: o palco não tem um canvas na página.");
    __reactBridge.guard.check?.(host, this.element);
    const view = host.ownerDocument.defaultView;
    if (!view || (view.getComputedStyle(host).position || "static") === "static") host.style.position = "relative";
    Object.assign(this.element.style, { position: "absolute", left: `${canvas.offsetLeft}px`, top: `${canvas.offsetTop}px` });
    this.x = x;
    this.y = y;
    host.appendChild(this.element);
    __reactBridge.syncTree(this.element);
    return this;
  }

  /** Desmonta o componente e tira o nó da página. Depois disso o objeto não volta a montar. */
  dispose(): void {
    if (this._disposed) return;
    this._leave();
    this._disposed = true;
    this.element.remove();
    this._unmountLater();
  }

  override addEventListener(type: string, listener: (event: any) => void, useCapture = false, priority = 0, useWeakReference = false): void {
    super.addEventListener(type, listener, useCapture, priority, useWeakReference);
    if (EVENT_PROP.test(type)) this._schedule();
  }

  override removeEventListener(type: string, listener: (event: any) => void, useCapture = false): void {
    super.removeEventListener(type, listener, useCapture);
    if (EVENT_PROP.test(type)) this._schedule();
  }

  /** @internal */
  override _sync(): void {
    const was = this._onStage;
    super._sync();
    if (!was && this._onStage) this._schedule();
  }

  /** @internal */
  override _leave(): void {
    const was = this._onStage;
    super._leave();
    if (was) this._unmountLater();
  }

  /** @internal Várias mudanças no mesmo turno viram um só render. */
  _schedule(): void {
    // `_values` ainda não existe quando a classe base chama métodos no construtor
    if (this._queued || this._disposed) return;
    this._queued = true;
    queueMicrotask(() => {
      this._queued = false;
      this._renderNow();
    });
  }

  /** @internal */
  _renderNow(): void {
    if (this._disposed || !this._onStage || !this._component) return;
    const props = { ...this._values };
    for (const type of this._listeners.keys()) {
      if (!EVENT_PROP.test(type) || props[type] !== undefined) continue;
      let callback = this._callbacks.get(type);
      if (!callback) {
        callback = (...args: any[]) => void this.dispatchEvent(new HtmlEvent(type, false, false, args));
        this._callbacks.set(type, callback);
      }
      props[type] = callback;
    }
    this._reactRoot ??= createRoot(this.element);
    this._reactRoot.render(createElement(this._component, props));
  }

  /**
   * @internal Adiado: sair do palco pode acontecer no meio de um render do React (que não deixa
   * desmontar de dentro dele), e mover o objeto (sai e volta) não deve perder o estado.
   */
  _unmountLater(): void {
    queueMicrotask(() => {
      if (this._onStage && !this._disposed) return;
      this._reactRoot?.unmount();
      this._reactRoot = null;
    });
  }
}
