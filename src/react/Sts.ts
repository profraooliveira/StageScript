import {
  createElement,
  forwardRef,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type AllHTMLAttributes,
  type DependencyList,
  type ReactElement,
  type Ref,
} from "react";
import type { HtmlObject } from "stagescript";
import { attach, detach, type StsClass } from "./attach";

/**
 * Liga uma instância de `cls` ao nó que receber `ref`. Devolve `[ref, instância]`;
 * a instância é `null` até o nó montar. Mudar `cls`, o nó ou `deps` cria uma instância nova.
 */
export function useStsObject<T extends HtmlObject>(
  cls: StsClass<T>,
  deps: DependencyList = [],
): [(element: Element | null) => void, T | null] {
  const [element, setElement] = useState<Element | null>(null);
  const [object, setObject] = useState<T | null>(null);
  const ref = useCallback((node: Element | null) => setElement(node), []);
  useLayoutEffect(() => {
    if (!element) return;
    const created = attach(cls, element);
    setObject(() => created);
    return () => {
      detach(created);
      setObject(null);
    };
  }, [element, cls, ...deps]);
  return [ref, object];
}

export type StsProps<T extends HtmlObject = HtmlObject> = AllHTMLAttributes<HTMLElement> & {
  /** tag do nó criado pelo React (padrão: `div`) */
  as?: string;
  /** classe `.sts` (ou TS) que estende `HtmlSprite` ou outra de `stagescript.html.*` */
  stsClass: StsClass<T>;
  ref?: Ref<T>;
};

function StsElement<T extends HtmlObject>({ as = "div", stsClass, ...rest }: StsProps<T>, ref: Ref<T>): ReactElement {
  const element = useRef<HTMLElement>(null);
  const object = useRef<T | null>(null);
  useLayoutEffect(() => {
    const created = (object.current = attach(stsClass, element.current!));
    return () => {
      object.current = null;
      detach(created);
    };
  }, [stsClass, as]);
  useImperativeHandle(ref, () => object.current as T, [stsClass, as]);
  return createElement(as, { ...rest, ref: element });
}

/** `<Sts as="section" stsClass={Painel} ref={painel}>`: o nó é do React, o objeto é da classe. */
export const Sts = forwardRef(StsElement as any) as unknown as <T extends HtmlObject>(props: StsProps<T>) => ReactElement;
