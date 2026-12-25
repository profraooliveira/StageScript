/**
 * Classes que estendem `stagescript.react.Component`: campos `public` são props, os demais são
 * estado. Aqui ficam a detecção e o tipo das props (`declare readonly props`), que o `.d.ts`
 * leva para o TSX.
 */
import ts from "typescript";
import { Rewriter } from "./rewriter";

/**
 * A superclasse (direta ou não) é o `Component` de `stagescript/react`? `componentFile` é o arquivo
 * do runtime que o declara: uma classe do usuário com o mesmo nome e caminho não conta.
 */
export function isComponentClass(checker: ts.TypeChecker, node: ts.ClassDeclaration, componentFile?: string): boolean {
  const symbol = node.name && checker.getSymbolAtLocation(node.name);
  if (!symbol) return false;
  const seen = new Set<ts.Symbol>();
  const queue = [checker.getDeclaredTypeOfSymbol(symbol)];
  for (let i = 0; i < queue.length; i++) {
    const type = queue[i]!;
    if (!type.isClassOrInterface()) continue;
    for (const base of checker.getBaseTypes(type)) {
      const found = base.getSymbol();
      if (!found || seen.has(found)) continue;
      seen.add(found);
      const file = found.declarations?.[0]?.getSourceFile().fileName;
      if (found.name === "Component" && file !== undefined && file === componentFile) return true;
      queue.push(base);
    }
  }
  return false;
}

interface Field {
  node: ts.PropertyDeclaration;
  name: string;
  isPublic: boolean;
}

/** Campos de instância graváveis (sem `static`, `const` e `declare`). */
function instanceFields(node: ts.ClassDeclaration): Field[] {
  const skip = ts.ModifierFlags.Static | ts.ModifierFlags.Readonly | ts.ModifierFlags.Ambient;
  return node.members.flatMap((m) => {
    if (!ts.isPropertyDeclaration(m) || !ts.isIdentifier(m.name)) return [];
    const flags = ts.getCombinedModifierFlags(m);
    return flags & skip ? [] : [{ node: m, name: m.name.text, isPublic: !!(flags & ts.ModifierFlags.Public) }];
  });
}

export function componentFields(node: ts.ClassDeclaration): { props: string[]; state: string[] } {
  const fields = instanceFields(node);
  return {
    props: fields.filter((f) => f.isPublic).map((f) => f.name),
    state: fields.filter((f) => !f.isPublic).map((f) => f.name),
  };
}

/** Nomes que o `React.Component` usa na própria instância. */
const RESERVED = new Set(["props", "state", "context", "refs", "updater"]);

export function declareComponentProps(
  checker: ts.TypeChecker,
  file: ts.SourceFile,
  componentFile: string | undefined,
  report: (pos: number, message: string) => void,
) {
  const rw = new Rewriter(file.text);
  let changed = false;
  for (const node of file.statements) {
    if (!ts.isClassDeclaration(node) || !isComponentClass(checker, node, componentFile)) continue;
    const own: string[] = [];
    for (const field of instanceFields(node)) {
      if (RESERVED.has(field.name)) {
        report(field.node.name.getStart(file), `"${field.name}" é reservado pelo React num componente: use outro nome.`);
      }
      if (field.isPublic) own.push(`${field.name}?: ${field.node.type?.getText(file) ?? "any"}`);
    }
    // herda as props de um componente `.sts` pai
    const parent = node.heritageClauses?.find((h) => h.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
    const parentSymbol = parent && checker.getTypeAtLocation(parent).getConstructSignatures()[0]?.getReturnType();
    const declaration = parentSymbol?.getSymbol()?.valueDeclaration;
    const inherits = !!declaration && ts.isClassDeclaration(declaration) && isComponentClass(checker, declaration, componentFile);
    const members = `{ ${[...own, "children?: any"].join("; ")} }`;
    const type = inherits ? `${parent!.getText(file)}["props"] & ${members}` : members;
    rw.insert(node.members.pos, ` declare readonly props: ${type};`);
    changed = true;
  }
  return changed ? rw.apply() : undefined;
}
