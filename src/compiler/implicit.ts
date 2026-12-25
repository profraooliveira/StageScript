/**
 * Imports implícitos: os nomes públicos de `stagescript.*` valem sem `import`. O compilador gera um
 * import sintético e só o que for de fato referenciado vai para o bundle.
 */
import ts from "typescript";
import { isExpressionIdentifier } from "./scope";

/**
 * Exportados pelo runtime que continuam exigindo `import`: os temporizadores e o `ImageDecoder` da
 * cena 3D (os do navegador seguem valendo) e o que é infraestrutura. Os demais nomes iguais aos do navegador (`Event`,
 * `MouseEvent`...) passam a ser os do runtime.
 */
export const IMPLICIT_EXCEPTIONS = new Set([
  "setTimeout",
  "setInterval",
  "clearTimeout",
  "clearInterval",
  "ImageDecoder",
  "run",
  "registerClass",
]);

export const isImplicit = (name: string): boolean => !name.startsWith("__") && !IMPLICIT_EXCEPTIONS.has(name);

/** Classes das entradas opcionais: nunca implícitas, mas o erro sugere o `import`. */
export const OPTIONAL_IMPORTS: Record<string, string> = {
  Component: "stagescript.react.Component",
  ReactComponent: "stagescript.react.ReactComponent",
  Sts: "stagescript.react.Sts",
  StsStage: "stagescript.react.StsStage",
  SignalRClient: "stagescript.net.SignalRClient",
};

const DECLARES = new Set(["var", "const", "let", "function", "type", "enum", "namespace"]);

/** Nomes declarados no nível do arquivo ou do `package`: um import com o mesmo nome colidiria. */
export function topLevelNames(tokens: { text: string }[]): Set<string> {
  const out = new Set<string>();
  /** uma entrada por chave aberta: é o bloco do `package`? */
  const braces: boolean[] = [];
  let pkg = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!.text;
    if (t === "package") pkg = true;
    else if (t === "{") {
      braces.push(pkg);
      pkg = false;
    } else if (t === "}") braces.pop();
    else if (DECLARES.has(t) && braces.every(Boolean) && tokens[i - 1]?.text !== ".") {
      const name = tokens[i + 1]?.text === "*" ? tokens[i + 2] : tokens[i + 1];
      if (name) out.add(name.text);
    }
  }
  return out;
}

/**
 * Dos nomes implícitos de um módulo, os que o JavaScript emitido usa (`values`) e os que só
 * aparecem em tipos (`types`, necessários no `.d.ts`). `file` é a fonte final, antes da emissão.
 */
export function usedNames(
  checker: ts.TypeChecker,
  file: ts.SourceFile,
  code: string,
  names: Set<string>,
): { values: string[]; types: string[] } {
  if (!names.size) return { values: [], types: [] };
  const bindings = new Map<ts.Symbol, string>();
  for (const s of file.statements) {
    const named = ts.isImportDeclaration(s) ? s.importClause?.namedBindings : undefined;
    if (!named || !ts.isNamedImports(named)) continue;
    for (const e of named.elements) {
      const symbol = names.has(e.name.text) && checker.getSymbolAtLocation(e.name);
      if (symbol) bindings.set(symbol, e.name.text);
    }
  }
  const referenced = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node) && names.has(node.text)) {
      const symbol =
        ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
          ? checker.getShorthandAssignmentValueSymbol(node.parent)
          : checker.getSymbolAtLocation(node);
      const name = symbol && bindings.get(symbol);
      if (name) referenced.add(name);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);

  const emitted = new Set<string>();
  const collect = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && referenced.has(node.text) && isExpressionIdentifier(node)) emitted.add(node.text);
    ts.forEachChild(node, collect);
  };
  collect(ts.createSourceFile("m.js", code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS));
  return {
    values: [...referenced].filter((n) => emitted.has(n)),
    types: [...referenced].filter((n) => !emitted.has(n)),
  };
}
