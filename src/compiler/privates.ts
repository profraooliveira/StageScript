/**
 * `private` do AS3 é um membro distinto por classe; no JS (e no TS) o nome seria um só.
 * Só os privados que colidiriam são renomeados (`v` → `v$p$pacote$Classe`): os demais mantêm o
 * nome, do qual dependem a ligação de instâncias por nome e a reflexão.
 * Roda depois de `resolveScope`, quando todo acesso a membro já é explícito.
 */
import ts from "typescript";
import { Rewriter, type Rewritten } from "./rewriter";
import { isRepeatable } from "./scope";

interface Member {
  declaration: ts.ClassElement;
  name: string;
  isPrivate: boolean;
  isStatic: boolean;
}

interface Class {
  symbol: ts.Symbol;
  node: ts.ClassDeclaration;
  file: ts.SourceFile;
  key: string;
  members: Member[];
  /** nome original → novo */
  renamed: Map<string, string>;
}

/** Símbolos da classe e das superclasses de um tipo. */
function lineage(checker: ts.TypeChecker, type: ts.Type, out: ts.Symbol[] = []): ts.Symbol[] {
  if (type.flags & ts.TypeFlags.TypeParameter) type = checker.getBaseConstraintOfType(type) ?? type;
  const symbol = type.getSymbol();
  if (!symbol || out.includes(symbol)) return out;
  out.push(symbol);
  if (symbol.flags & ts.SymbolFlags.Class) {
    for (const base of checker.getBaseTypes(checker.getDeclaredTypeOfSymbol(symbol) as ts.InterfaceType)) lineage(checker, base, out);
  }
  return out;
}

export function renamePrivates(checker: ts.TypeChecker, files: { file: ts.SourceFile; key: string }[]): Map<ts.SourceFile, Rewritten> {
  const classes = new Map<ts.Symbol, Class>();
  for (const { file, key } of files) {
    for (const node of file.statements) {
      if (!ts.isClassDeclaration(node) || !node.name) continue;
      const symbol = checker.getSymbolAtLocation(node.name);
      if (!symbol) continue;
      const members: Member[] = [];
      for (const declaration of node.members) {
        if (!declaration.name || !ts.isIdentifier(declaration.name)) continue;
        const flags = ts.getCombinedModifierFlags(declaration);
        members.push({
          declaration,
          name: declaration.name.text,
          isPrivate: !!(flags & ts.ModifierFlags.Private),
          isStatic: !!(flags & ts.ModifierFlags.Static),
        });
      }
      const simple = key.slice(key.lastIndexOf("/") + 1);
      const suffix = `$p$${key.replace(/[^\w$]/g, "$")}${node.name.text === simple ? "" : `$${node.name.text}`}`;
      classes.set(symbol, { symbol, node, file, key: suffix, members, renamed: new Map() });
    }
  }

  const ancestors = new Map<Class, ts.Symbol[]>();
  for (const c of classes.values()) ancestors.set(c, lineage(checker, checker.getDeclaredTypeOfSymbol(c.symbol)).slice(1));

  let any = false;
  for (const c of classes.values()) {
    const [base] = checker.getBaseTypes(checker.getDeclaredTypeOfSymbol(c.symbol) as ts.InterfaceType);
    const baseClass = base?.getSymbol();
    const baseStatic = baseClass?.valueDeclaration ? checker.getTypeOfSymbolAtLocation(baseClass, c.node) : undefined;
    for (const m of c.members) {
      if (!m.isPrivate) continue;
      const inherited = (m.isStatic ? baseStatic : base)?.getProperty(m.name);
      // membros de `Function` (`name`, `length`) não são herança de classe
      const collides =
        (inherited && !inherited.declarations?.[0]?.getSourceFile().fileName.startsWith("/lib/")) ||
        [...classes.values()].some(
          (d) => ancestors.get(d)!.includes(c.symbol) && d.members.some((x) => x.name === m.name && x.isStatic === m.isStatic && !x.isPrivate),
        );
      if (collides) {
        c.renamed.set(m.name, m.name + c.key);
        any = true;
      }
    }
  }

  const out = new Map<ts.SourceFile, Rewritten>();
  if (!any) return out;

  for (const { file } of files) {
    const rw = new Rewriter(file.text);
    let changed = false;
    const replace = (node: ts.Node, text: string): void => {
      rw.replace(node.getStart(file), node.end, text);
      changed = true;
    };

    /** A classe (entre as que envolvem `node`) cujo privado `name` é acessado por `receiver`. */
    const access = (node: ts.Node, receiver: ts.Expression, name: string): { renamed: string; dynamic: boolean } | undefined => {
      for (let p: ts.Node = node; p.parent; p = p.parent) {
        if (!ts.isClassDeclaration(p) || !p.name) continue;
        const c = classes.get(checker.getSymbolAtLocation(p.name)!);
        const renamed = c?.renamed.get(name);
        if (!c || !renamed) continue;
        const type = checker.getTypeAtLocation(receiver);
        if (type.flags & ts.TypeFlags.Any) return { renamed, dynamic: true };
        if (lineage(checker, type).includes(c.symbol)) return { renamed, dynamic: false };
      }
      return undefined;
    };

    const visit = (node: ts.Node): void => {
      if (ts.isClassDeclaration(node) && node.name) {
        const c = classes.get(checker.getSymbolAtLocation(node.name)!);
        for (const m of c?.members ?? []) {
          const renamed = m.isPrivate && c!.renamed.get(m.name);
          if (renamed) replace(m.declaration.name!, renamed);
        }
      } else if (ts.isPropertyAccessExpression(node) && node.expression.kind !== ts.SyntaxKind.SuperKeyword) {
        const found = access(node, node.expression, node.name.text);
        if (found && !found.dynamic) replace(node.name, found.renamed);
        else if (found && isRepeatable(node.expression) && !node.questionDotToken) {
          rw.replace(node.expression.end, node.end, `[__pk(${node.expression.getText(file)}, "${found.renamed}", "${node.name.text}")]`);
          changed = true;
        }
      } else if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)) {
        const found = access(node, node.expression, node.argumentExpression.text);
        if (found && !found.dynamic) replace(node.argumentExpression, JSON.stringify(found.renamed));
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
    if (changed) out.set(file, rw.apply());
  }
  return out;
}

/** Os diagnósticos mostram os nomes como foram escritos. */
export function originalNames(message: string, renamed: Set<string>): string {
  const clean = message.replace(/\$[pq]\$[\w$]*/g, "");
  const missing = /^Property '([\w$]+)' does not exist on type '(.+?)'\./.exec(clean);
  return missing && renamed.has(missing[1]!)
    ? `Property '${missing[1]}' is private and only accessible within its class.`
    : clean;
}
