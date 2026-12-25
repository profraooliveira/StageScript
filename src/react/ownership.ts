/**
 * Regra de posse: o que o React criou, só o React move, remove ou troca.
 * Uma classe `.sts` pode ler, estilizar, ouvir eventos e gerenciar os filhos que ela mesma criou
 * dentro de um nó folha (um nó em que o React não renderiza filho nenhum).
 */
import { __reactBridge } from "stagescript";

export class ReactOwnershipError extends Error {
  override name = "ReactOwnershipError";
}

/** O React marca os nós que cria com propriedades `__reactFiber$…` (React 17 a 19). */
function reactKey(node: object, prefix: string): string | undefined {
  return Object.keys(node).find((key) => key.startsWith(prefix));
}

export const createdByReact = (node: Node): boolean => !!reactKey(node, "__reactFiber$");

/** Nó em que o React não renderiza filhos: pode ser cedido ao StageScript. */
function isLeaf(element: Element): boolean {
  if (Array.from(element.childNodes).some(createdByReact)) return false;
  const key = reactKey(element, "__reactProps$");
  const props = key ? (element as any)[key] : undefined;
  const children = props?.children;
  const empty = children === undefined || children === null || typeof children === "boolean" ||
    (Array.isArray(children) && children.every((c) => c === null || c === undefined || typeof c === "boolean"));
  return empty && !props?.dangerouslySetInnerHTML;
}

const describe = (element: Element): string =>
  `<${element.localName}${element.id ? ` id="${element.id}"` : ""}>`;

export function checkOwnership(container: Element, moved: Element | null): void {
  if (moved && createdByReact(moved)) {
    throw new ReactOwnershipError(
      `Regra de posse: ${describe(moved)} foi criado pelo React e não pode ser movido nem removido pelo StageScript. ` +
        "Mude o estado no React para que ele renderize outra coisa.",
    );
  }
  if (reactKey(container, "__reactContainer$") || (createdByReact(container) && !isLeaf(container))) {
    throw new ReactOwnershipError(
      `Regra de posse: o conteúdo de ${describe(container)} pertence ao React. ` +
        "Adicione filhos ou texto apenas num nó que o React deixe vazio (um nó folha cedido à classe).",
    );
  }
}

__reactBridge.guard.check = checkOwnership;
