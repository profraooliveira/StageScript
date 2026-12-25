import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** Qualquer objeto com eventos no estilo AS3 (Stage, Sprite, HtmlObject, componente `.sts`...). */
export interface StsEventTarget {
  addEventListener(type: string, listener: (event: any) => void, useCapture?: boolean, priority?: number): void;
  removeEventListener(type: string, listener: (event: any) => void, useCapture?: boolean): void;
}

export type StsEventSource = StsEventTarget | RefObject<StsEventTarget | null> | null | undefined;

/**
 * Ouve `type` em `target` enquanto o componente estiver montado. O listener chamado é sempre o
 * do último render (sem closure desatualizada). Aceita o objeto ou um ref para ele.
 */
export function useStsEvent(target: StsEventSource, type: string, listener: (event: any) => void, useCapture = false): void {
  const latest = useRef(listener);
  useLayoutEffect(() => {
    latest.current = listener;
  });
  const subscription = useRef<{ target: StsEventTarget; type: string; useCapture: boolean; off: () => void } | null>(null);

  const release = (): void => {
    subscription.current?.off();
    subscription.current = null;
  };

  // sem lista de dependências: um ref pode mudar de objeto sem que `target` mude
  useEffect(() => {
    const found = target && "current" in target ? target.current : (target as StsEventTarget | null | undefined);
    const now = subscription.current;
    if (now && now.target === found && now.type === type && now.useCapture === useCapture) return;
    release();
    if (!found) return;
    const handler = (event: any): void => latest.current(event);
    found.addEventListener(type, handler, useCapture);
    subscription.current = { target: found, type, useCapture, off: () => found.removeEventListener(type, handler, useCapture) };
  });
  useEffect(() => release, []);
}
