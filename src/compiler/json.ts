/**
 * Tabelas de campos de `Json`: decide quais classes `.sts` precisam de uma (as que chegam a
 * parâmetros `JsonClass<T>`/`JsonBody` do runtime, mais as marcadas com `[Json]`) e monta as
 * linhas a partir dos tipos declarados. A emissão do `__json` fica em `transformers.ts`.
 */
import ts from "typescript";
import { SRC } from "./host";

const K = ts.SyntaxKind;

/** Como `JsonType` no runtime, com a classe ainda por resolver na emissão. */
export type FieldSpec =
  | { code: "n" | "i" | "u" | "s" | "b" | "d" | "*" | "a" | "x" }
  | { list: FieldSpec }
  /** `module`: classe principal de outro `.sts` (`__m[chave]`); `local`: identificador do arquivo */
  | { module: string }
  | { local: string };

export interface JsonField {
  property: string;
  type: FieldSpec;
  required: boolean;
  /** nome no JSON, quando difere da propriedade */
  name?: string;
}

export interface JsonClassTable {
  fields: JsonField[];
  dynamic: boolean;
}

interface Meta {
  json?: boolean;
  name?: string;
  required?: boolean;
  transient?: boolean;
}

type ClassNode = ts.ClassDeclaration;

interface Info {
  node: ClassNode;
  file: ts.SourceFile;
  key: string;
  marked: boolean;
  fields: (JsonField & { refs: ClassNode[]; at: number })[];
}

type Report = (file: ts.SourceFile, position: number, message: string) => void;

/** Comentários `/*@sts {...}*\/` que antecedem o nó. */
function metadata(node: ts.Node, file: ts.SourceFile): Meta | undefined {
  let result: Meta | undefined;
  // `getLeadingCommentRanges` ignora comentário na mesma linha do token anterior
  for (const [, json] of file.text.slice(node.pos, node.getStart(file)).matchAll(/\/\*@sts (\{.*?\})\*\//g)) {
    const data = JSON.parse(json!) as Meta;
    if (!data.transient) data.json = true;
    result = { ...result, ...data };
  }
  return result;
}

const hasModifier = (node: ts.Node, flag: ts.ModifierFlags): boolean =>
  !!(ts.getCombinedModifierFlags(node as ts.Declaration) & flag);

export function jsonTables(
  checker: ts.TypeChecker,
  files: { file: ts.SourceFile; key: string }[],
  report: Report,
): Map<ClassNode, JsonClassTable> {
  const classes = new Map<ClassNode, Info>();
  for (const { file, key } of files) {
    for (const node of file.statements) {
      if (ts.isClassDeclaration(node) && node.name) {
        classes.set(node, { node, file, key, marked: !!metadata(node, file)?.json, fields: [] });
      }
    }
  }

  /** Classe `.sts` do projeto que é a instância deste tipo. */
  const projectClass = (type: ts.Type): ClassNode | undefined => {
    const declaration = type.getSymbol()?.declarations?.find(ts.isClassDeclaration);
    return declaration && classes.has(declaration) ? declaration : undefined;
  };

  /* ---------- tipos dos campos ---------- */

  function fieldType(info: Info, type: ts.Type, refs: ClassNode[]): FieldSpec {
    const flags = type.flags;
    if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return { code: "*" };
    if (flags & (ts.TypeFlags.NumberLike | ts.TypeFlags.EnumLike)) return { code: "n" };
    if (flags & ts.TypeFlags.StringLike) return { code: "s" };
    if (flags & ts.TypeFlags.BooleanLike) return { code: "b" };
    if (checker.isArrayType(type)) {
      const element = checker.getTypeArguments(type as ts.TypeReference)[0]!;
      return element.flags & ts.TypeFlags.Any ? { code: "a" } : { list: fieldType(info, element, refs) };
    }
    const symbol = type.getSymbol();
    if (!symbol) return { code: "x" };
    if (symbol.name === "Date" && symbol.declarations?.some((d) => d.getSourceFile().fileName.startsWith("/lib/"))) return { code: "d" };
    if (symbol.name === "Object") return { code: "*" };
    if (!(symbol.flags & ts.SymbolFlags.Class)) return { code: "x" };

    const declaration = symbol.declarations?.find(ts.isClassDeclaration);
    const user = declaration && classes.get(declaration);
    if (user) {
      const name = user.node.name!.text;
      refs.push(user.node);
      if (user.file === info.file) return { local: name };
      // classes secundárias de outro arquivo não saem do módulo dele
      if (name === user.key.slice(user.key.lastIndexOf("/") + 1)) return { module: user.key };
      return { code: "x" };
    }
    // classe do runtime ou de um módulo externo: só com o nome que o arquivo importou
    for (const statement of info.file.statements) {
      if (!ts.isImportDeclaration(statement)) continue;
      const bindings = statement.importClause?.namedBindings;
      const names = [statement.importClause?.name, ...(bindings && ts.isNamedImports(bindings) ? bindings.elements.map((e) => e.name) : [])];
      for (const local of names) {
        let found = local && checker.getSymbolAtLocation(local);
        if (found && found.flags & ts.SymbolFlags.Alias) found = checker.getAliasedSymbol(found);
        if (found === symbol) return { local: local!.text };
      }
    }
    return { code: "x" };
  }

  /** `int` e `uint` somem no type checker: a leitura começa pelo nó do tipo. */
  function nodeType(info: Info, node: ts.TypeNode | undefined, at: ts.Node, refs: ClassNode[]): FieldSpec {
    if (!node) return fieldType(info, checker.getTypeAtLocation(at), refs);
    if (ts.isParenthesizedTypeNode(node)) return nodeType(info, node.type, at, refs);
    if (node.kind === K.AnyKeyword) return { code: "*" };
    let element: ts.TypeNode | undefined;
    if (ts.isArrayTypeNode(node)) element = node.elementType;
    else if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
      const name = node.typeName.text;
      if (name === "int") return { code: "i" };
      if (name === "uint") return { code: "u" };
      if (name === "__Object") return { code: "*" };
      if (name === "__Fn") return { code: "x" };
      if (name === "Array") element = node.typeArguments?.[0];
    }
    if (element) return element.kind === K.AnyKeyword ? { code: "a" } : { list: nodeType(info, element, element, refs) };
    return fieldType(info, checker.getTypeFromTypeNode(node), refs);
  }

  /* ---------- membros ---------- */

  for (const info of classes.values()) {
    const { node, file } = info;
    const accessors = new Map<string, { get?: ts.GetAccessorDeclaration; set?: ts.SetAccessorDeclaration; meta?: Meta }>();
    const add = (name: ts.Identifier, meta: Meta | undefined, type: ts.TypeNode | undefined, at: ts.Node): void => {
      const refs: ClassNode[] = [];
      const property = name.text;
      const original = property.replace(/\$p\$.*$/, "");
      const jsonName = meta?.name ?? original;
      info.fields.push({
        property,
        type: nodeType(info, type, at, refs),
        required: !!meta?.required,
        name: jsonName === property ? undefined : jsonName,
        refs,
        at: name.getStart(file),
      });
    };
    for (const member of node.members) {
      const meta = metadata(member, file);
      const name = member.name && ts.isIdentifier(member.name) ? member.name : undefined;
      const nonInstance = hasModifier(member, ts.ModifierFlags.Static | ts.ModifierFlags.Readonly);
      if (ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) {
        if (!name || nonInstance) {
          if (meta?.json) report(file, member.getStart(file), "[Json] não se aplica a membro static.");
          continue;
        }
        const pair = accessors.get(name.text) ?? {};
        accessors.set(name.text, pair);
        if (ts.isGetAccessorDeclaration(member)) pair.get = member;
        else pair.set = member;
        if (meta) pair.meta = { ...pair.meta, ...meta };
        continue;
      }
      if (!ts.isPropertyDeclaration(member) || !name) {
        if (meta) report(file, member.getStart(file), "[Json] e [Transient] só valem para campos, get/set e classes.");
        continue;
      }
      if (nonInstance) {
        if (meta?.json) report(file, member.getStart(file), "[Json] não se aplica a static nem const.");
        continue;
      }
      if (meta?.transient || hasModifier(member, ts.ModifierFlags.Ambient)) continue;
      const isPublic = hasModifier(member, ts.ModifierFlags.Public);
      if (isPublic || meta?.json) add(name, meta, member.type, name);
    }
    for (const { get, set, meta } of accessors.values()) {
      if (!meta?.json || meta.transient) continue;
      if (!get) report(file, set!.getStart(file), "[Json] em `set` precisa do `get` correspondente.");
      else add(get.name as ts.Identifier, meta, get.type ?? set?.parameters[0]?.type, get.name);
    }
  }

  /* ---------- herança ---------- */

  const parent = (node: ClassNode): ClassNode | undefined => {
    const clause = node.heritageClauses?.find((h) => h.token === K.ExtendsKeyword)?.types[0];
    if (!clause) return undefined;
    let symbol = checker.getSymbolAtLocation(clause.expression);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    const declaration = symbol?.declarations?.find(ts.isClassDeclaration);
    return declaration && classes.has(declaration) ? declaration : undefined;
  };
  const children = new Map<ClassNode, ClassNode[]>();
  for (const node of classes.keys()) {
    const base = parent(node);
    if (base) children.set(base, [...(children.get(base) ?? []), node]);
  }
  /** Superclasse fora do projeto (runtime ou biblioteca)? */
  const fromRuntime = (node: ClassNode): boolean => {
    const base = parent(node);
    if (base) return fromRuntime(base);
    return !!node.heritageClauses?.some((h) => h.token === K.ExtendsKeyword);
  };

  /* ---------- raízes ---------- */

  const decoded = new Set<ClassNode>();
  const encoded = new Set<ClassNode>();
  let unknown = false;
  const untyped = ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter;

  /** Classes alcançadas por um valor que será codificado. */
  function bodyType(type: ts.Type, seen: Set<ts.Type>): void {
    if (seen.has(type)) return;
    seen.add(type);
    if (type.flags & untyped) {
      unknown = true;
      return;
    }
    if (type.isUnion()) return type.types.forEach((t) => bodyType(t, seen));
    if (checker.isArrayType(type) || checker.isTupleType(type)) {
      return checker.getTypeArguments(type as ts.TypeReference).forEach((t) => bodyType(t, seen));
    }
    const own = projectClass(type);
    if (own) return void encoded.add(own);
    const symbol = type.getSymbol();
    if (!symbol) return;
    if (symbol.name === "Object" || symbol.name === "Class") unknown = true;
    else if (symbol.flags & (ts.SymbolFlags.ObjectLiteral | ts.SymbolFlags.TypeLiteral | ts.SymbolFlags.Interface)) {
      // literais e interfaces: o que está nas propriedades
      if (symbol.declarations?.some((d) => d.getSourceFile().fileName.startsWith(SRC))) {
        for (const p of type.getProperties()) bodyType(checker.getTypeOfSymbol(p), seen);
      }
    }
  }

  /** Literais são percorridos pela sintaxe: a união dos elementos pode esconder uma classe. */
  function body(e: ts.Expression): void {
    if (ts.isParenthesizedExpression(e)) return body(e.expression);
    if (ts.isArrayLiteralExpression(e)) return e.elements.forEach((x) => body(ts.isSpreadElement(x) ? x.expression : x));
    if (ts.isObjectLiteralExpression(e)) {
      for (const p of e.properties) {
        if (ts.isPropertyAssignment(p)) body(p.initializer);
        else if (ts.isShorthandPropertyAssignment(p)) body(p.name);
        else if (ts.isSpreadAssignment(p)) body(p.expression);
      }
      return;
    }
    if (e.kind === K.NullKeyword || (ts.isIdentifier(e) && e.text === "undefined")) return;
    if (ts.isConditionalExpression(e)) return [e.whenTrue, e.whenFalse].forEach(body);
    bodyType(checker.getTypeAtLocation(e), new Set());
  }

  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const declaration = checker.getResolvedSignature(node)?.getDeclaration();
      declaration?.parameters?.forEach((parameter, i) => {
        const argument = node.arguments?.[i];
        const type = parameter.type;
        if (!argument || !type || !ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) return;
        if (type.typeName.text === "JsonBody") body(argument);
        else if (type.typeName.text === "JsonClass") {
          const value = checker.getTypeAtLocation(argument);
          const constructed = value.getConstructSignatures()[0]?.getReturnType();
          const own = constructed && projectClass(constructed);
          if (own) decoded.add(own);
          else if (!constructed || constructed.flags & untyped) unknown = true;
        }
      });
    }
    ts.forEachChild(node, visit);
  }
  for (const { file } of files) visit(file);

  /* ---------- fechamento ---------- */

  const selected = new Set<ClassNode>();
  /** superclasses (que somam campos) e, com `down`, as subclasses */
  const close = (into: Set<ClassNode>, node: ClassNode, down: boolean): void => {
    if (into.has(node)) return;
    into.add(node);
    const info = classes.get(node)!;
    for (const field of info.fields) for (const ref of field.refs) close(into, ref, down);
    const base = parent(node);
    if (base) close(into, base, false);
    if (down) for (const child of children.get(node) ?? []) close(into, child, true);
  };
  for (const node of encoded) close(selected, node, true);
  const reachedByDecode = new Set<ClassNode>();
  for (const node of decoded) close(reachedByDecode, node, false);
  for (const node of decoded) close(selected, node, true);
  for (const info of classes.values()) if (info.marked) close(selected, info.node, true);
  if (unknown) for (const node of classes.keys()) if (!fromRuntime(node)) close(selected, node, true);
  // um campo marcado num `.sts` sem uso visível (só TS decodifica) pede `[Json]` na classe

  /* ---------- erros ---------- */

  for (const node of reachedByDecode) {
    // o construtor pode ser herdado
    let owner: ClassNode | undefined = node;
    let constructor: ts.ConstructorDeclaration | undefined;
    while (owner && !(constructor = owner.members.find(ts.isConstructorDeclaration))) owner = parent(owner);
    if (constructor?.parameters.some((p) => !p.initializer && !p.questionToken && !p.dotDotDotToken)) {
      const { file } = classes.get(owner!)!;
      report(file, constructor.getStart(file), `${node.name!.text}: o construtor precisa funcionar sem argumentos para ser usado com Json.decode`);
    }
  }

  const tables = new Map<ClassNode, JsonClassTable>();
  for (const info of classes.values()) {
    const { node, file } = info;
    if (!selected.has(node) && !info.fields.length) continue;
    const names = new Map<string, string>();
    const chain: Info[] = [];
    for (let c: ClassNode | undefined = node; c; c = parent(c)) chain.unshift(classes.get(c)!);
    for (const owner of chain) {
      for (const field of owner.fields) {
        const name = field.name ?? field.property;
        const other = names.get(name);
        if (other !== undefined && other !== field.property && owner === info && selected.has(node)) {
          report(file, field.at, `${node.name!.text}: dois campos com o nome "${name}" no JSON.`);
        }
        names.set(name, field.property);
      }
    }
    if (!selected.has(node)) continue;
    tables.set(node, {
      fields: info.fields.map(({ property, type, required, name }) => ({ property, type, required, name })),
      dynamic: node.members.some(ts.isIndexSignatureDeclaration),
    });
  }
  return tables;
}
