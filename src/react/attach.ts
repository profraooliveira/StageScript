import { HtmlObject, __reactBridge } from "stagescript";
import { createdByReact } from "./ownership";
import { ReactComponent } from "./ReactComponent";

export type StsClass<T extends HtmlObject = HtmlObject> = new (element?: any) => T;

/** Liga uma instância de `cls` ao nó criado pelo React (o equivalente ao atributo `sts-class`). */
export function attach<T extends HtmlObject>(cls: StsClass<T>, element: Element): T {
  if (!((cls as unknown) === HtmlObject || cls?.prototype instanceof HtmlObject)) {
    throw new TypeError(`stsClass precisa estender stagescript.html.HtmlObject (recebido: ${cls?.name ?? cls}).`);
  }
  return __reactBridge.construct(cls, element) as T;
}

/** Despacha REMOVED_FROM_STAGE e solta os listeners nativos e o ENTER_FRAME da instância. */
export function detach(object: HtmlObject): void {
  try {
    object._leave();
    // o nó fica (o React é dono dele) e a próxima instância criaria outra cópia: sai o que a classe montou
    for (const node of Array.from(object.element.querySelectorAll("*"))) {
      if (__reactBridge.wrappers.get(node) instanceof ReactComponent && !createdByReact(node)) node.remove();
    }
  } finally {
    object._dispose();
    if (__reactBridge.wrappers.get(object.element) === object) __reactBridge.wrappers.delete(object.element);
  }
}
