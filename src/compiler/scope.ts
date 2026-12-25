/**
 * Segunda passada sobre o TypeScript traduzido, guiada pelo type checker:
 * `this`/`Classe.` implícitos, casts `Classe(x)` e (em `resolveKeys`) chaves de `Dictionary`.
 */
import ts from "typescript";
import { Rewriter } from "./rewriter";
import { HELPERS_FILE } from "./host";

/** O identificador está numa posição de expressão (é uma leitura/escrita de nome)? */
export function isExpressionIdentifier(node: ts.Identifier): boolean {
  const p = node.parent;
  if (!p) return false;
  if (ts.isPropertyAccessExpression(p)) return p.expression === node;
  if (ts.isQualifiedName(p) || ts.isTypeReferenceNode(p) || ts.isTypeQueryNode(p)) return false;
  if (ts.isLabeledStatement(p) || ts.isBreakStatement(p) || ts.isContinueStatement(p)) return false;
  if (ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) return false;
  if (ts.isImportClause(p) || ts.isNamespaceImport(p)) return false;
  if (ts.isExpressionWithTypeArguments(p)) {
    return ts.isHeritageClause(p.parent) && p.parent.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassLike(p.parent.parent);
  }
  if (ts.isBindingElement(p) && p.propertyName === node) return false;
  if (ts.isShorthandPropertyAssignment(p)) return true;
  // `<div>` é uma tag da página, não o nome de um membro; `<Item>` é uma classe
  if ((ts.isJsxOpeningElement(p) || ts.isJsxSelfClosingElement(p) || ts.isJsxClosingElement(p)) && p.tagName === node) {
    return !/^[a-z]|-/.test(node.text);
  }
  return (p as ts.NamedDeclaration).name !== node;
}

export function isDictionary(checker: ts.TypeChecker, expr: ts.Expression): boolean {
  const symbol = checker.getTypeAtLocation(expr).getSymbol();
  return symbol?.name === "Dictionary" && symbol.declarations?.[0]?.getSourceFile().fileName === HELPERS_FILE;
}

function isLocal(symbol: ts.Symbol, file: ts.SourceFile): boolean {
  const d = symbol.valueDeclaration;
  if (!d || d.getSourceFile() !== file) return false;
  if (
    !(
      ts.isVariableDeclaration(d) ||
      ts.isParameter(d) ||
      ts.isBindingElement(d) ||
      ts.isFunctionDeclaration(d) ||
      ts.isFunctionExpression(d)
    )
  ) {
    return false;
  }
  return !!ts.findAncestor(d.parent, ts.isFunctionLike) || (ts.isVariableDeclaration(d) && ts.isCatchClause(d.parent));
}

type MemberDeclaration = ts.Declaration & { parent: ts.ClassLikeDeclaration | ts.InterfaceDeclaration };

function classMember(type: ts.Type, name: string, from: ts.ClassLikeDeclaration): MemberDeclaration | undefined {
  const d = type.getProperty(name)?.declarations?.[0];
  if (!d) return undefined;
  const owner = ts.isParameter(d) ? d.parent.parent : d.parent;
  if (!owner) return undefined;
  // interfaces da lib padrão (Object, Function...) não são membros da classe
  const libraryInterface = ts.isInterfaceDeclaration(owner) && owner.getSourceFile().fileName.startsWith("/lib/");
  if (!(ts.isClassLike(owner) || ts.isInterfaceDeclaration(owner)) || libraryInterface) return undefined;
  if (ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Private && owner !== from) return undefined;
  return d as MemberDeclaration;
}

function isClassValue(checker: ts.TypeChecker, id: ts.Identifier): boolean {
  let symbol = checker.getSymbolAtLocation(id);
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  if (!symbol) return false;
  if (symbol.flags & ts.SymbolFlags.Class) return true;
  const d = symbol.valueDeclaration;
  return !!d && ts.isVariableDeclaration(d) && !!d.type && /^(__|Runtime)Interface</.test(d.type.getText());
}

/** Métodos de `Object` que o AS3 permite chamar sem `this`. */
const OBJECT_MEMBERS = new Set(["hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toString", "valueOf"]);

type ClassFunction = ts.ConstructorDeclaration | ts.MethodDeclaration | ts.AccessorDeclaration;

function insideInit(node: ts.Node, stop: ts.Node): boolean {
  for (let p = node.parent; p && p !== stop; p = p.parent) {
    if (ts.isCallExpression(p) && ts.isIdentifier(p.expression) && /^__init(Async)?$/.test(p.expression.text)) return true;
  }
  return false;
}

export function resolveScope(checker: ts.TypeChecker, file: ts.SourceFile) {
  const rw = new Rewriter(file.text);
  let changed = false;
  const needSelf = new Set<ClassFunction>();

  function qualify(id: ts.Identifier): string | undefined {
    const cls = ts.findAncestor(id.parent, ts.isClassLike);
    if (!cls || !cls.name) return undefined;
    const symbol = checker.getSymbolAtLocation(id);
    if (symbol && isLocal(symbol, file)) return undefined;
    const classSymbol = checker.getSymbolAtLocation(cls.name);
    if (!classSymbol) return undefined;

    // membro da classe que contém o identificador
    let member: ts.Node = id;
    while (member.parent && member.parent !== cls) member = member.parent;
    const inStatic =
      ts.isClassStaticBlockDeclaration(member) ||
      (ts.isClassElement(member) && !!(ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static));

    const instance = classMember(checker.getDeclaredTypeOfSymbol(classSymbol), id.text, cls);
    if (instance && !inStatic) {
      // dentro de função aninhada o `this` do JS se perde
      let scope: ts.Node = id.parent;
      let nested = false;
      while (scope !== member && scope.parent) {
        if (ts.isFunctionExpression(scope) || ts.isFunctionDeclaration(scope)) nested = true;
        scope = scope.parent;
      }
      if (!nested) return "this.";
      // valor inicial de um `var` de roteiro: a `function` anônima usa o `__self` de `__init`
      if (insideInit(id, member)) return "__self.";
      if (
        ts.isMethodDeclaration(member) ||
        ts.isConstructorDeclaration(member) ||
        ts.isGetAccessorDeclaration(member) ||
        ts.isSetAccessorDeclaration(member)
      ) {
        needSelf.add(member);
        return "__self.";
      }
      return "this.";
    }
    const statics = classMember(checker.getTypeOfSymbolAtLocation(classSymbol, cls), id.text, cls);
    if (statics && ts.getCombinedModifierFlags(statics) & ts.ModifierFlags.Static) {
      const owner = statics.parent.name;
      if (!owner || owner.text === cls.name.text) return `${cls.name.text}.`;
      const visible = checker
        .getSymbolsInScope(id, ts.SymbolFlags.Value | ts.SymbolFlags.Alias)
        .some((s) => s.name === owner.text);
      return `${visible ? owner.text : cls.name.text}.`;
    }
    if (!inStatic && OBJECT_MEMBERS.has(id.text)) return "this.";
    return undefined;
  }

  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node)) {
      if (!isExpressionIdentifier(node) || ts.isExpressionWithTypeArguments(node.parent)) return;
      const prefix = qualify(node);
      const call = node.parent;
      if (ts.isShorthandPropertyAssignment(call)) {
        if (prefix) {
          rw.insert(node.getStart(file), `${node.text}: ${prefix}`);
          changed = true;
        }
      } else if (prefix) {
        rw.insert(node.getStart(file), prefix);
        changed = true;
      } else if (ts.isCallExpression(call) && call.expression === node && call.arguments.length === 1 && isClassValue(checker, node)) {
        const open = file.text.indexOf("(", node.end);
        rw.replace(node.getStart(file), open + 1, `__cast(${node.text}, `);
        changed = true;
      }
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(file);

  for (const fn of needSelf) {
    if (!fn.body) continue;
    const superCall = fn.body.statements.find(
      (s) => ts.isExpressionStatement(s) && ts.isCallExpression(s.expression) && s.expression.expression.kind === ts.SyntaxKind.SuperKeyword,
    );
    rw.insert(superCall ? superCall.end : fn.body.getStart(file) + 1, "; var __self = this;");
  }

  return changed ? rw.apply() : undefined;
}

/** Expressão que pode ser repetida sem efeito colateral. */
export function isRepeatable(e: ts.Expression): boolean {
  if (ts.isIdentifier(e) || e.kind === ts.SyntaxKind.ThisKeyword) return true;
  return ts.isPropertyAccessExpression(e) && !e.questionDotToken && isRepeatable(e.expression);
}

const PRIMITIVE = ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.ESSymbolLike;

/**
 * `d[obj]` e `obj in d` de `Dictionary` (ou de um `*`/`Object` que pode ser um).
 * Roda depois de `resolveScope`: um campo sem `this.` não tem tipo antes.
 */
export function resolveKeys(checker: ts.TypeChecker, file: ts.SourceFile) {
  const rw = new Rewriter(file.text);
  let changed = false;
  const wrap = (node: ts.Node, key: ts.Expression, open: string): void => {
    changed = true;
    rw.insert(key.getStart(file), open);
    ts.forEachChild(node, visit);
    rw.insert(key.end, ")");
  };
  /** prefixo do helper a aplicar à chave, ou undefined */
  const helper = (target: ts.Expression, key: ts.Expression): string | undefined => {
    if (isDictionary(checker, target)) return "__key(";
    if (!(checker.getTypeAtLocation(target).flags & ts.TypeFlags.Any) || !isRepeatable(target)) return undefined;
    const type = checker.getTypeAtLocation(key);
    const parts = type.isUnion() ? type.types : [type];
    return parts.every((t) => t.flags & PRIMITIVE) ? undefined : `__dkey(${target.getText(file)}, `;
  };
  function visit(node: ts.Node): void {
    if (ts.isElementAccessExpression(node)) {
      const open = helper(node.expression, node.argumentExpression);
      if (open) return wrap(node, node.argumentExpression, open);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InKeyword) {
      const open = helper(node.right, node.left);
      if (open) return wrap(node, node.left, open);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return changed ? rw.apply() : undefined;
}
