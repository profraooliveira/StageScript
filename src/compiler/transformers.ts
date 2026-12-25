/**
 * Transformer `before` do `program.emit`: semântica AS3 que o TypeScript não tem.
 * `is`/`as`, métodos vinculados, coerção int/uint, valores padrão, campos e ligação
 * entre módulos.
 */
import ts from "typescript";
import { isExpressionIdentifier, isRepeatable } from "./scope";
import { SRC } from "./host";
import { componentFields, isComponentClass } from "./components";
import { RUN_METHOD } from "./script";
import type { FieldSpec, JsonClassTable } from "./json";

const K = ts.SyntaxKind;
type IntKind = "int" | "uint" | undefined;

/** `Array.NUMERIC` etc. */
const ARRAY_CONSTANTS: Record<string, number> = {
  CASEINSENSITIVE: 1,
  DESCENDING: 2,
  UNIQUESORT: 4,
  RETURNINDEXEDARRAY: 8,
  NUMERIC: 16,
};

/** Métodos AS3 de Array/Vector atendidos por helpers. */
const ARRAY_METHODS = new Set(["sort", "sortOn", "removeAt", "insertAt"]);

const ERRORS = new Set(["Error", "TypeError", "RangeError", "ReferenceError"]);

const COMPOUND = new Map<ts.SyntaxKind, ts.BinaryOperator>([
  [K.PlusEqualsToken, K.PlusToken],
  [K.MinusEqualsToken, K.MinusToken],
  [K.AsteriskEqualsToken, K.AsteriskToken],
  [K.SlashEqualsToken, K.SlashToken],
  [K.PercentEqualsToken, K.PercentToken],
  [K.LessThanLessThanEqualsToken, K.LessThanLessThanToken],
  [K.GreaterThanGreaterThanEqualsToken, K.GreaterThanGreaterThanToken],
  [K.GreaterThanGreaterThanGreaterThanEqualsToken, K.GreaterThanGreaterThanGreaterThanToken],
  [K.AmpersandEqualsToken, K.AmpersandToken],
  [K.BarEqualsToken, K.BarToken],
  [K.CaretEqualsToken, K.CaretToken],
  [K.BarBarEqualsToken, K.BarBarToken],
  [K.AmpersandAmpersandEqualsToken, K.AmpersandAmpersandToken],
]);

function typeName(type: ts.TypeNode | undefined): string | undefined {
  return type && ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) ? type.typeName.text : undefined;
}

function intKind(type: ts.TypeNode | undefined): IntKind {
  const name = typeName(type);
  return name === "int" || name === "uint" ? name : undefined;
}

/**
 * Coerção do valor de um `return`: em função `async`, vale o tipo dentro da `Promise`. Fora dela
 * a `Promise<int>` é o próprio valor devolvido e não pode ser convertida.
 */
function returnKind(fn: ts.FunctionLikeDeclaration | undefined): IntKind {
  const type = fn?.type;
  const isAsync = !!fn && !!(ts.getCombinedModifierFlags(fn) & ts.ModifierFlags.Async);
  if (isAsync && typeName(type) === "Promise") return intKind((type as ts.TypeReferenceNode).typeArguments?.[0]);
  return intKind(type);
}

export function as3Transformer(
  checker: ts.TypeChecker,
  componentFile?: string,
  tables: Map<ts.ClassDeclaration, JsonClassTable> = new Map(),
  /** arquivos de roteiro → sufixo dos nomes internos */
  scripts: Map<string, string> = new Map(),
): ts.TransformerFactory<ts.SourceFile> {
  return (context) => (file) => {
    const f = context.factory;
    const script = scripts.get(file.fileName);
    /** nomes importados de outros arquivos .sts → chave no registro `__m` */
    const imports = new Map<ts.Symbol, string>();
    for (const s of file.statements) {
      if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue;
      const path = s.moduleSpecifier.text;
      const bindings = s.importClause?.namedBindings;
      if (!path.startsWith(SRC) || !bindings || !ts.isNamedImports(bindings)) continue;
      for (const e of bindings.elements) {
        const symbol = checker.getSymbolAtLocation(e.name);
        if (symbol) imports.set(symbol, path.slice(SRC.length));
      }
    }

    const moduleRef = (key: string): ts.Expression =>
      f.createElementAccessExpression(f.createIdentifier("__m"), f.createStringLiteral(key));
    const call = (name: string, args: ts.Expression[]): ts.Expression =>
      f.createCallExpression(f.createIdentifier(name), undefined, args);
    const assign = (left: ts.Expression, right: ts.Expression): ts.Expression =>
      f.createBinaryExpression(left, K.EqualsToken, right);

    function coerce(e: ts.Expression, kind: IntKind): ts.Expression {
      if (!kind) return e;
      const operator = kind === "int" ? K.BarToken : K.GreaterThanGreaterThanGreaterThanToken;
      return f.createParenthesizedExpression(
        f.createBinaryExpression(f.createParenthesizedExpression(e), operator, f.createNumericLiteral(0)),
      );
    }

    /** Tipo int/uint declarado para o destino de uma atribuição. */
    function targetKind(target: ts.Expression): IntKind {
      if (ts.isParenthesizedExpression(target)) return targetKind(target.expression);
      if (ts.isElementAccessExpression(target)) {
        const d = declarationOf(target.expression);
        const type = d && (d as ts.VariableDeclaration).type;
        return type && ts.isArrayTypeNode(type) ? intKind(type.elementType) : undefined;
      }
      const d = declarationOf(target);
      if (!d) return undefined;
      if (ts.isSetAccessorDeclaration(d)) return intKind(d.parameters[0]?.type);
      return intKind((d as ts.VariableDeclaration).type);
    }

    function declarationOf(e: ts.Expression): ts.Declaration | undefined {
      const name = ts.isPropertyAccessExpression(e) ? e.name : ts.isIdentifier(e) ? e : undefined;
      return name && checker.getSymbolAtLocation(name)?.declarations?.[0];
    }

    function visitExpression(e: ts.Expression): ts.Expression {
      return ts.visitNode(e, visit, ts.isExpression) as ts.Expression;
    }

    /** `alvo op= valor` em destino int/uint, avaliando o alvo uma única vez. */
    function intAssign(target: ts.Expression, compute: (current: ts.Expression) => ts.Expression, kind: IntKind): ts.Expression {
      while (ts.isParenthesizedExpression(target)) target = target.expression;
      const simple = (n: ts.Expression): boolean =>
        ts.isIdentifier(n) ||
        n.kind === K.ThisKeyword ||
        ts.isLiteralExpression(n) ||
        (ts.isPropertyAccessExpression(n) && simple(n.expression));
      const visited = visitTarget(target);
      if (
        ts.isElementAccessExpression(visited) &&
        ts.isElementAccessExpression(target) &&
        !(simple(target.expression) && simple(target.argumentExpression))
      ) {
        const o = f.createUniqueName("o");
        const k = f.createUniqueName("k");
        const access = f.createElementAccessExpression(o, k);
        const arrow = f.createArrowFunction(
          undefined,
          undefined,
          [o, k].map((n) => f.createParameterDeclaration(undefined, undefined, n)),
          undefined,
          undefined,
          assign(access, coerce(compute(access), kind)),
        );
        return f.createCallExpression(f.createParenthesizedExpression(arrow), undefined, [
          visited.expression,
          visited.argumentExpression,
        ]);
      }
      return f.createParenthesizedExpression(assign(visited, coerce(compute(visited), kind)));
    }

    /** Destino de atribuição: nunca vira `__bm`. */
    function visitTarget(e: ts.Expression): ts.Expression {
      if (ts.isPropertyAccessExpression(e)) {
        return f.updatePropertyAccessExpression(e, visitExpression(e.expression), e.name);
      }
      return visitExpression(e);
    }

    function isCallee(node: ts.Node): boolean {
      let n = node;
      while (ts.isParenthesizedExpression(n.parent)) n = n.parent;
      const p = n.parent;
      if (ts.isTaggedTemplateExpression(p)) return p.tag === n;
      return (ts.isCallExpression(p) || ts.isNewExpression(p)) && p.expression === n;
    }

    function isAssignmentTarget(node: ts.Node): boolean {
      const p = node.parent;
      if (ts.isDeleteExpression(p)) return true;
      return ts.isBinaryExpression(p) && p.left === node && p.operatorToken.kind === K.EqualsToken;
    }

    function isMethodValue(node: ts.PropertyAccessExpression): boolean {
      if (isCallee(node) || isAssignmentTarget(node)) return false;
      const d = checker.getSymbolAtLocation(node.name)?.declarations?.[0];
      if (!d) return false;
      if (ts.isMethodDeclaration(d)) return ts.isClassLike(d.parent);
      // interfaces do usuário (.sts); as da lib padrão ficam como estão
      return ts.isMethodSignature(d) && d.getSourceFile().fileName.startsWith(SRC);
    }

    /* ---------- valores padrão ---------- */

    function defaultValue(type: ts.TypeNode | undefined): ts.Expression | undefined {
      if (!type || type.kind === K.AnyKeyword) return undefined;
      if (intKind(type)) return f.createNumericLiteral(0);
      if (type.kind === K.NumberKeyword) return f.createIdentifier("NaN");
      if (type.kind === K.BooleanKeyword) return f.createFalse();
      return f.createNull();
    }

    /** Tipo da variável de um `for in`/`for each`: a tradução o passa ao helper (`__values<int>`). */
    function loopType(loop: ts.Node): ts.TypeNode | undefined {
      return ts.isForOfStatement(loop) && ts.isCallExpression(loop.expression) ? loop.expression.typeArguments?.[0] : undefined;
    }

    /**
     * O AS3 iça todo `var` para o topo da função com o padrão do tipo: vale antes da declaração
     * e mesmo que o bloco que o declara não execute.
     */
    function hoisted(fn: ts.FunctionLikeDeclaration): ts.Statement[] {
      const skip = new Set(fn.parameters.map((p) => p.name.getText(file)));
      const declarations: ts.VariableDeclaration[] = [];
      const walk = (node: ts.Node): void => {
        if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
        if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          ts.isVariableDeclarationList(node.parent) &&
          !(node.parent.flags & ts.NodeFlags.BlockScoped)
        ) {
          const value = defaultValue(node.type ?? loopType(node.parent.parent));
          if (value && !skip.has(node.name.text)) {
            skip.add(node.name.text);
            declarations.push(f.createVariableDeclaration(node.name.text, undefined, undefined, value));
          }
        }
        ts.forEachChild(node, walk);
      };
      if (fn.body) ts.forEachChild(fn.body, walk);
      return declarations.length ? [f.createVariableStatement(undefined, declarations)] : [];
    }

    function prologue(fn: ts.FunctionLikeDeclaration): ts.Statement[] {
      const coercions: ts.Statement[] = [];
      for (const p of fn.parameters) {
        const kind = intKind(p.type);
        if (kind && ts.isIdentifier(p.name)) {
          const name = f.createIdentifier(p.name.text);
          coercions.push(f.createExpressionStatement(assign(name, coerce(name, kind))));
        }
      }
      return [...hoisted(fn), ...coercions];
    }

    function visitFunction(node: ts.FunctionLikeDeclaration): ts.Node {
      const added = node.body ? prologue(node) : [];
      const visited = ts.visitEachChild(node, visit, context) as ts.FunctionLikeDeclaration;
      if (!added.length || !visited.body) return visited;
      const body = ts.isBlock(visited.body)
        ? f.updateBlock(visited.body, [...added, ...visited.body.statements])
        : f.createBlock([...added, f.createReturnStatement(visited.body)], true);
      if (ts.isMethodDeclaration(visited))
        return f.updateMethodDeclaration(visited, visited.modifiers, visited.asteriskToken, visited.name, visited.questionToken, visited.typeParameters, visited.parameters, visited.type, body);
      if (ts.isConstructorDeclaration(visited))
        return f.updateConstructorDeclaration(visited, visited.modifiers, visited.parameters, body);
      if (ts.isSetAccessorDeclaration(visited))
        return f.updateSetAccessorDeclaration(visited, visited.modifiers, visited.name, visited.parameters, body);
      if (ts.isGetAccessorDeclaration(visited))
        return f.updateGetAccessorDeclaration(visited, visited.modifiers, visited.name, visited.parameters, visited.type, body);
      if (ts.isFunctionDeclaration(visited))
        return f.updateFunctionDeclaration(visited, visited.modifiers, visited.asteriskToken, visited.name, visited.typeParameters, visited.parameters, visited.type, body);
      if (ts.isFunctionExpression(visited))
        return f.updateFunctionExpression(visited, visited.modifiers, visited.asteriskToken, visited.name, visited.typeParameters, visited.parameters, visited.type, body);
      if (ts.isArrowFunction(visited))
        return f.updateArrowFunction(visited, visited.modifiers, visited.typeParameters, visited.parameters, visited.type, visited.equalsGreaterThanToken, body);
      return visited;
    }

    /* ---------- classes: campos ---------- */

    function isConstant(e: ts.Expression): boolean {
      if (ts.isNumericLiteral(e) || ts.isStringLiteral(e)) return true;
      if (e.kind === K.TrueKeyword || e.kind === K.FalseKeyword || e.kind === K.NullKeyword) return true;
      if (ts.isPrefixUnaryExpression(e)) return isConstant(e.operand) && e.operator === K.MinusToken;
      return ts.isIdentifier(e) && (e.text === "NaN" || e.text === "Infinity");
    }

    const isSuperCall = (s: ts.Statement): boolean =>
      ts.isExpressionStatement(s) && ts.isCallExpression(s.expression) && s.expression.expression.kind === K.SuperKeyword;

    /** Insere a criação dos campos logo depois do `super()`, criando o construtor se preciso. */
    function withFields(members: ts.ClassElement[], fields: ts.Statement[], derived: boolean): ts.ClassElement[] {
      if (!fields.length) return members;
      const index = members.findIndex((m) => ts.isConstructorDeclaration(m) && !!m.body);
      if (index < 0) {
        const forward = f.createExpressionStatement(
          f.createCallExpression(f.createSuper(), undefined, [f.createSpreadElement(f.createIdentifier("arguments"))]),
        );
        const body = f.createBlock(derived ? [forward, ...fields] : fields, true);
        return [f.createConstructorDeclaration(undefined, [], body), ...members];
      }
      const ctor = members[index] as ts.ConstructorDeclaration;
      const statements = [...ctor.body!.statements];
      let at = 0;
      if (derived) {
        const found = statements.findIndex(isSuperCall);
        at = found < 0 ? statements.length : found + 1;
      }
      statements.splice(at, 0, ...fields);
      const updated = f.updateConstructorDeclaration(ctor, ctor.modifiers, ctor.parameters, f.updateBlock(ctor.body!, statements));
      return members.map((m, i) => (i === index ? updated : m));
    }

    /**
     * Campos de instância viram propriedades próprias criadas depois do `super()`, sem
     * sobrescrever o que a superclasse já atribuiu. Constantes também vão para o prototype,
     * para que já valham enquanto o construtor da superclasse roda (como no AS3).
     */
    function visitClass(node: ts.ClassDeclaration): ts.Node[] {
      const after: ts.Statement[] = [];
      const fields: ts.Statement[] = [];
      const members: ts.ClassElement[] = [];
      /** corpo do roteiro: valores iniciais e instruções soltas, na ordem do texto */
      const body: ts.Statement[] = [];
      const locals: ts.Statement[] = [];
      let async = false;
      let self = false;
      for (const m of node.members) {
        if (script !== undefined && ts.isMethodDeclaration(m) && ts.isIdentifier(m.name) && RUN_METHOD.test(m.name.text)) {
          locals.push(...hoisted(m));
          async ||= !!(ts.getCombinedModifierFlags(m) & ts.ModifierFlags.Async);
          body.push(...ts.visitNodes(m.body!.statements, visit, ts.isStatement));
          continue;
        }
        if (!ts.isPropertyDeclaration(m) || !ts.isIdentifier(m.name)) {
          members.push(ts.visitNode(m, visit, ts.isClassElement) as ts.ClassElement);
          continue;
        }
        // `declare` é só tipo (o `props` dos componentes)
        if (ts.getCombinedModifierFlags(m) & ts.ModifierFlags.Ambient) {
          members.push(m);
          continue;
        }
        const isStatic = !!(ts.getCombinedModifierFlags(m) & ts.ModifierFlags.Static);
        const kind = intKind(m.type);
        if (script !== undefined && m.initializer) {
          let initial = m.initializer;
          if (ts.isCallExpression(initial) && ts.isIdentifier(initial.expression) && /^__init(Async)?$/.test(initial.expression.text)) {
            async ||= initial.expression.text === "__initAsync";
            self = true;
            initial = ((initial.arguments[0] as ts.ArrowFunction).body as ts.ParenthesizedExpression).expression;
          }
          const field = f.createPropertyAccessExpression(f.createThis(), m.name.text);
          const statement = f.createExpressionStatement(assign(field, coerce(visitExpression(initial), kind)));
          ts.setSourceMapRange(statement, m);
          body.push(statement);
          const declared = f.createStringLiteral(m.name.text);
          fields.push(f.createExpressionStatement(call("__field", [f.createThis(), declared, defaultValue(m.type) ?? f.createVoidZero()])));
          continue;
        }
        const value = m.initializer ? coerce(visitExpression(m.initializer), kind) : defaultValue(m.type);
        if (isStatic || !node.name) {
          members.push(f.updatePropertyDeclaration(m, m.modifiers, m.name, undefined, m.type, value));
          continue;
        }
        const name = f.createStringLiteral(m.name.text);
        if (value && (!m.initializer || isConstant(m.initializer))) {
          const prototype = f.createPropertyAccessExpression(f.createIdentifier(node.name.text), "prototype");
          after.push(f.createExpressionStatement(assign(f.createPropertyAccessExpression(prototype, m.name.text), value)));
        }
        fields.push(f.createExpressionStatement(call("__field", [f.createThis(), name, value ?? f.createVoidZero()])));
      }
      if (node.name && isComponentClass(checker, node, componentFile)) {
        const { props, state } = componentFields(node);
        const list = (names: string[]): ts.Expression => f.createArrayLiteralExpression(names.map((n) => f.createStringLiteral(n)));
        const value = f.createObjectLiteralExpression([
          f.createPropertyAssignment("props", list(props)),
          f.createPropertyAssignment("state", list(state)),
        ]);
        const target = f.createPropertyAccessExpression(f.createIdentifier(node.name.text), "__stsFields");
        after.push(f.createExpressionStatement(assign(target, value)));
      }
      if (script !== undefined) {
        const name = `__script$${script}`;
        const declare = self
          ? [f.createVariableStatement(undefined, [f.createVariableDeclaration("__self", undefined, undefined, f.createThis())])]
          : [];
        const modifiers = async ? [f.createModifier(K.AsyncKeyword)] : undefined;
        const block = f.createBlock([...declare, ...locals, ...body], true);
        members.push(f.createMethodDeclaration(modifiers, undefined, name, undefined, undefined, [], undefined, block));
        const start = f.createArrowFunction(
          undefined,
          undefined,
          [],
          undefined,
          undefined,
          f.createCallExpression(f.createPropertyAccessExpression(f.createThis(), name), undefined, []),
        );
        fields.push(f.createExpressionStatement(call("__script", [f.createThis(), start])));
      }
      const table = tables.get(ts.getOriginalNode(node) as ts.ClassDeclaration);
      if (node.name && table) after.push(f.createExpressionStatement(jsonTable(node.name.text, table)));
      const derived = !!node.heritageClauses?.some((h) => h.token === K.ExtendsKeyword);
      const heritage = ts.visitNodes(node.heritageClauses, visit, ts.isHeritageClause);
      const updated = f.updateClassDeclaration(node, node.modifiers, node.name, node.typeParameters, heritage, withFields(members, fields, derived));
      return [updated, ...after];
    }

    /** `__json(Classe, [[prop, tipo, obrigatório?, nome?], ...], dynamic?)` */
    function jsonTable(className: string, table: JsonClassTable): ts.Expression {
      const text = (value: string): ts.Expression => f.createStringLiteral(value);
      const lazy = (value: ts.Expression): ts.Expression =>
        f.createArrowFunction(undefined, undefined, [], undefined, undefined, value);
      const type = (spec: FieldSpec): ts.Expression => {
        if ("code" in spec) return text(spec.code);
        if ("list" in spec) return f.createArrayLiteralExpression([type(spec.list)]);
        return lazy("module" in spec ? moduleRef(spec.module) : f.createIdentifier(spec.local));
      };
      const rows = table.fields.map((field) => {
        const row: ts.Expression[] = [text(field.property), type(field.type)];
        if (field.required || field.name) row.push(f.createNumericLiteral(field.required ? 1 : 0));
        if (field.name) row.push(text(field.name));
        return f.createArrayLiteralExpression(row);
      });
      const args: ts.Expression[] = [f.createIdentifier(className), f.createArrayLiteralExpression(rows, true)];
      if (table.dynamic) args.push(f.createNumericLiteral(1));
      return call("__json", args);
    }

    /* ---------- Array/Vector, erros e acesso dinâmico ---------- */

    const isAny = (e: ts.Expression): boolean => !!(checker.getTypeAtLocation(e).flags & ts.TypeFlags.Any);

    function isList(e: ts.Expression): boolean {
      const type = checker.getTypeAtLocation(e);
      return checker.isArrayType(type);
    }

    /** Elemento int/uint do Vector referido por `e`. */
    function elementKind(e: ts.Expression): IntKind {
      const d = declarationOf(e);
      const type = d && (d as ts.VariableDeclaration).type;
      return type && ts.isArrayTypeNode(type) ? intKind(type.elementType) : undefined;
    }

    /** Valor das posições criadas ao aumentar `length`. */
    function fillValue(e: ts.Expression): ts.Expression | undefined {
      const type = checker.getTypeAtLocation(e);
      if (!checker.isArrayType(type)) return undefined;
      const element = checker.getTypeArguments(type as ts.TypeReference)[0]!;
      if (element.flags & ts.TypeFlags.Any) return undefined;
      if (element.flags & ts.TypeFlags.NumberLike) return f.createNumericLiteral(0);
      if (element.flags & ts.TypeFlags.BooleanLike) return f.createFalse();
      return f.createNull();
    }

    function visitCall(node: ts.CallExpression): ts.Expression | undefined {
      const callee = node.expression;
      if (!ts.isPropertyAccessExpression(callee) || callee.questionDotToken || callee.expression.kind === K.SuperKeyword) return undefined;
      const name = callee.name.text;
      const target = callee.expression;
      const from = name === "push" || name === "unshift" ? 0 : name === "insertAt" ? 1 : name === "splice" ? 2 : -1;
      const kind = from < 0 ? undefined : elementKind(target);
      const helper = ARRAY_METHODS.has(name) && (isList(target) || isAny(target));
      if (!kind && !helper) return undefined;
      const args = node.arguments.map((a, i) =>
        kind && i >= from && !ts.isSpreadElement(a) ? coerce(visitExpression(a), kind) : visitExpression(a),
      );
      if (helper) return call(`__${name}`, [visitExpression(target), ...args]);
      return f.updateCallExpression(node, visitTarget(callee), node.typeArguments, args);
    }

    /** `for each (i in x)` com variável int/uint: converte no início de cada volta. */
    function visitForOf(node: ts.ForOfStatement): ts.Statement | undefined {
      const source = node.expression;
      if (!ts.isCallExpression(source) || !ts.isIdentifier(source.expression) || source.expression.text !== "__values") return undefined;
      const list = node.initializer;
      const name = ts.isVariableDeclarationList(list) ? list.declarations[0]!.name : list;
      const kind = intKind(source.typeArguments?.[0]) ?? (ts.isVariableDeclarationList(list) ? undefined : targetKind(list));
      if (!kind || !ts.isIdentifier(name)) return undefined;
      const id = f.createIdentifier(name.text);
      const body = ts.visitNode(node.statement, visit, ts.isStatement) as ts.Statement;
      const statements = ts.isBlock(body) ? body.statements : [body];
      const block = f.createBlock([f.createExpressionStatement(assign(id, coerce(id, kind))), ...statements], true);
      return f.updateForOfStatement(node, node.awaitModifier, list, visitExpression(source), block);
    }

    /** Posições em que um método de `*`/`Object` sai como valor. */
    function escapes(node: ts.Expression): boolean {
      let n: ts.Node = node;
      while (ts.isParenthesizedExpression(n.parent)) n = n.parent;
      const p = n.parent;
      if (ts.isCallExpression(p) || ts.isNewExpression(p)) return p.arguments?.includes(n as ts.Expression) ?? false;
      if (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p)) return p.initializer === n;
      if (ts.isBinaryExpression(p)) {
        // atribuído a algo ou comparado (identidade do método)
        const op = p.operatorToken.kind;
        if (op >= K.EqualsEqualsToken && op <= K.ExclamationEqualsEqualsToken) return true;
        return p.right === n && op === K.EqualsToken;
      }
      return ts.isReturnStatement(p) || ts.isArrayLiteralExpression(p) || ts.isJsxExpression(p);
    }

    function visit(node: ts.Node): ts.VisitResult<ts.Node | undefined> {
      if (ts.isImportDeclaration(node)) return undefined;

      if (ts.isCallExpression(node)) {
        const replaced = visitCall(node);
        if (replaced) return replaced;
      }
      if (ts.isForOfStatement(node)) {
        const replaced = visitForOf(node);
        if (replaced) return replaced;
      }
      if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && ERRORS.has(node.expression.text) && node.arguments?.length === 2) {
        const [message, id] = node.arguments;
        const created = f.updateNewExpression(node, node.expression, undefined, [visitExpression(message!)]);
        return call("__errorId", [created, visitExpression(id!)]);
      }
      if (ts.isPropertyAccessExpression(node) && !node.questionDotToken) {
        const name = node.name.text;
        if (ts.isIdentifier(node.expression) && node.expression.text === "Array" && name in ARRAY_CONSTANTS) {
          return f.createNumericLiteral(ARRAY_CONSTANTS[name]!);
        }
        if (name === "fixed" && !isAssignmentTarget(node) && isList(node.expression)) {
          return call("__fixed", [visitExpression(node.expression)]);
        }
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === K.EqualsToken && ts.isPropertyAccessExpression(node.left)) {
        const { expression, name } = node.left;
        if ((name.text === "length" || name.text === "fixed") && isList(expression)) {
          const args = [visitExpression(expression), visitExpression(node.right)];
          if (name.text === "fixed") return call("__setFixed", args);
          const fill = fillValue(expression);
          return call("__setLength", fill ? [...args, fill] : args);
        }
      }
      if (ts.isClassDeclaration(node)) return visitClass(node);
      if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return node;
      if (ts.isInterfaceDeclaration(node)) return node;

      if (ts.isShorthandPropertyAssignment(node)) {
        const symbol = checker.getShorthandAssignmentValueSymbol(node);
        const key = symbol && imports.get(symbol);
        if (key !== undefined) return f.createPropertyAssignment(node.name, moduleRef(key));
        return node;
      }

      if (ts.isIdentifier(node)) {
        if (isExpressionIdentifier(node)) {
          const symbol = checker.getSymbolAtLocation(node);
          const key = symbol && imports.get(symbol);
          if (key !== undefined) return moduleRef(key);
        }
        return node;
      }

      if (ts.isExpressionWithTypeArguments(node)) {
        return f.updateExpressionWithTypeArguments(node, visitExpression(node.expression), node.typeArguments);
      }

      if (ts.isFunctionLike(node)) return visitFunction(node as ts.FunctionLikeDeclaration);

      if (ts.isReturnStatement(node) && node.expression) {
        const fn = ts.findAncestor(node.parent, ts.isFunctionLike) as ts.FunctionLikeDeclaration | undefined;
        return f.updateReturnStatement(node, coerce(visitExpression(node.expression), returnKind(fn)));
      }

      if (ts.isVariableDeclaration(node) && node.initializer) {
        const value = coerce(visitExpression(node.initializer), intKind(node.type));
        return f.updateVariableDeclaration(node, node.name, node.exclamationToken, node.type, value);
      }

      if (ts.isAsExpression(node) && typeName(node.type) === "__As") {
        const query = (node.type as ts.TypeReferenceNode).typeArguments![0] as ts.TypeQueryNode;
        return call("__as", [visitExpression(node.expression), entity(query.exprName)]);
      }

      if (
        ts.isPropertyAccessExpression(node) &&
        !node.questionDotToken &&
        escapes(node) &&
        node.expression.kind !== K.SuperKeyword &&
        isRepeatable(node.expression) &&
        isAny(node.expression)
      ) {
        return call("__am", [visitExpression(node.expression), f.createStringLiteral(node.name.text)]);
      }

      if (ts.isPropertyAccessExpression(node) && isMethodValue(node)) {
        if (node.expression.kind === K.SuperKeyword) return call("__bind", [f.createThis(), node]);
        return call("__bm", [visitExpression(node.expression), f.createStringLiteral(node.name.text)]);
      }

      if (ts.isBinaryExpression(node)) {
        const op = node.operatorToken.kind;
        if (op === K.InstanceOfKeyword && file.text.slice(node.operatorToken.pos, node.operatorToken.getStart(file)).includes("@is")) {
          return call("__is", [visitExpression(node.left), visitExpression(node.right)]);
        }
        if (op === K.EqualsToken || COMPOUND.has(op)) {
          const kind = targetKind(node.left);
          if (kind) {
            const right = visitExpression(node.right);
            if (op === K.EqualsToken) return f.updateBinaryExpression(node, visitTarget(node.left), node.operatorToken, coerce(right, kind));
            const operator = COMPOUND.get(op)!;
            return intAssign(node.left, (current) => f.createBinaryExpression(current, operator, f.createParenthesizedExpression(right)), kind);
          }
          if (op === K.EqualsToken) {
            return f.updateBinaryExpression(node, visitTarget(node.left), node.operatorToken, visitExpression(node.right));
          }
        }
      }

      if (
        (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
        (node.operator === K.PlusPlusToken || node.operator === K.MinusMinusToken)
      ) {
        const kind = targetKind(node.operand);
        if (kind) {
          const up = node.operator === K.PlusPlusToken;
          const updated = intAssign(
            node.operand,
            (c) => f.createBinaryExpression(c, up ? K.PlusToken : K.MinusToken, f.createNumericLiteral(1)),
            kind,
          );
          const unused = ts.isExpressionStatement(node.parent) || ts.isForStatement(node.parent);
          if (ts.isPrefixUnaryExpression(node) || unused) return updated;
          // pós-fixado com valor usado: desfaz o passo sobre o resultado
          return coerce(f.createBinaryExpression(updated, up ? K.MinusToken : K.PlusToken, f.createNumericLiteral(1)), kind);
        }
      }

      return ts.visitEachChild(node, visit, context);
    }

    function entity(name: ts.EntityName): ts.Expression {
      if (ts.isQualifiedName(name)) return f.createPropertyAccessExpression(entity(name.left), name.right.text);
      const symbol = checker.getSymbolAtLocation(name);
      const key = symbol && imports.get(symbol);
      return key !== undefined ? moduleRef(key) : f.createIdentifier(name.text);
    }

    return ts.visitEachChild(file, visit, context);
  };
}
