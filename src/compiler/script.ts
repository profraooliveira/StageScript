/**
 * Modo roteiro: um arquivo sem `package` vira uma classe com o nome do arquivo. A tradução de
 * tokens já rodou; aqui o TypeScript acha os limites de cada declaração e instrução, e a classe é
 * montada só com inserções, sem mover nada: linhas e colunas continuam as do arquivo original.
 */
import ts from "typescript";
import { Rewriter, type Rewritten } from "./rewriter";
import { isComponentClass } from "./components";
import { SRC } from "./host";

/** Apelido do `Sprite` do runtime, para quando o arquivo já tem outro `Sprite`. */
export const RUNTIME_BASE = "__BaseSprite";

export interface ScriptBase {
  /** nome como escrito no `extends` */
  name: string;
  /** posição do nome no texto que entrou no tradutor */
  pos: number;
}

export interface ScriptInfo {
  /** nome da classe (o do arquivo) */
  name: string;
  /** sufixo único dos nomes internos (a chave do módulo) */
  suffix: string;
  base?: ScriptBase;
  /** nome da base de um roteiro sem `extends` (`Sprite`) */
  defaultBase?: string;
  /** funções soltas declaradas com `override` */
  overrides?: Set<string>;
}

/** Arquivo sem a palavra `package` fora de chaves, parênteses e colchetes. */
export function isScript(tokens: { text: string }[]): boolean {
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!.text;
    if (t === "{" || t === "(" || t === "[") depth++;
    else if (t === "}" || t === ")" || t === "]") depth--;
    else if (depth === 0 && t === "package" && tokens[i - 1]?.text !== "." && tokens[i + 1]?.text !== "=") return false;
  }
  return true;
}

export const scriptSuffix = (key: string): string => key.replace(/[^\p{ID_Continue}$]/gu, "$");

/** O nome do arquivo serve de nome de classe? */
export function isClassName(name: string): boolean {
  if (!/^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u.test(name)) return false;
  const kind = ts.identifierToKeywordKind(ts.factory.createIdentifier(name));
  return !kind || kind > ts.SyntaxKind.LastFutureReservedWord ? !["await", "eval", "arguments"].includes(name) : false;
}

/** `fase-1` → `Fase1`, para a sugestão de nome de arquivo. */
export function suggestedName(name: string): string {
  const joined = name
    .split(/[^\p{ID_Continue}]+/u)
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + p.slice(1))
    .join("");
  return isClassName(joined) ? joined : "Fase1";
}

/** Há `await` fora de funções aninhadas? */
function hasAwait(node: ts.Node): boolean {
  if (ts.isAwaitExpression(node) || (ts.isForOfStatement(node) && node.awaitModifier)) return true;
  if (ts.isFunctionLike(node)) return false;
  return !!ts.forEachChild(node, (child) => hasAwait(child) || undefined);
}

const hasFunctionExpression = (node: ts.Node): boolean =>
  ts.isFunctionExpression(node) || !!ts.forEachChild(node, (child) => hasFunctionExpression(child) || undefined);

export const RUN_METHOD = /^__sts\$\d+\$/;

type WrappedPass = Rewritten & { base?: { at: number; length: number; pos: number } };

export interface Wrapped {
  pass: WrappedPass;
  errors: { pos: number; message: string }[];
}

/**
 * Embrulha o TypeScript traduzido numa classe. Devolve undefined quando há erro de sintaxe: o
 * caminho normal do compilador o reporta.
 */
export function wrapScript(text: string, info: ScriptInfo & { jsx: boolean }): Wrapped | undefined {
  const file = ts.createSourceFile(info.jsx ? "s.tsx" : "s.ts", text, ts.ScriptTarget.ES2022, true);
  if ((file as ts.SourceFile & { parseDiagnostics: unknown[] }).parseDiagnostics.length) return undefined;
  const rw = new Rewriter(text);
  const errors: Wrapped["errors"] = [];

  const body = file.statements.filter((s) => !ts.isImportDeclaration(s) && !ts.isExportDeclaration(s));
  const base = info.base?.name ?? info.defaultBase ?? "Sprite";
  const opening = `export class ${info.name} extends `;
  const start = body[0]?.getStart(file) ?? text.length;
  rw.insert(start, `${opening}${base} { `);

  let run: ts.Statement[] = [];
  let runs = 0;
  const close = (): void => {
    if (!run.length) return;
    const async = run.some(hasAwait) ? "async " : "";
    rw.insert(run[0]!.getStart(file), `private ${async}__sts$${runs++}$${info.suffix}() { `);
    rw.insert(run[run.length - 1]!.end, " }");
    run = [];
  };

  for (const statement of body) {
    if (ts.isVariableStatement(statement)) {
      close();
      field(statement);
    } else if (ts.isFunctionDeclaration(statement)) {
      close();
      const keyword = statement.getChildren(file).find((c) => c.kind === ts.SyntaxKind.FunctionKeyword)!;
      const next = /^\s*/.exec(text.slice(keyword.end))![0].length;
      const override = info.overrides?.has(statement.name!.text) ? "override " : "";
      rw.replace(keyword.getStart(file), keyword.end + next, override);
    } else if (ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement)) {
      errors.push({ pos: statement.getStart(file), message: "`type`, `enum` e `namespace` não valem num roteiro: declare em arquivo próprio." });
    } else if (ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement)) {
      // o tradutor já reportou
    } else {
      run.push(statement);
    }
  }
  close();
  rw.insert(text.length, "\n}");

  /** a vírgula que separa dois declaradores, pulando as que estiverem em comentários */
  function commaAfter(pos: number): number {
    const scanner = ts.createScanner(ts.ScriptTarget.ES2022, true, ts.LanguageVariant.Standard, text);
    scanner.resetTokenState(pos);
    while (scanner.scan() !== ts.SyntaxKind.CommaToken && scanner.getToken() !== ts.SyntaxKind.EndOfFileToken);
    return scanner.getTokenStart();
  }

  function field(statement: ts.VariableStatement): void {
    const list = statement.declarationList;
    const readonly = list.flags & ts.NodeFlags.Const ? "readonly " : "";
    const first = list.declarations[0]!;
    rw.replace(statement.getStart(file), first.getStart(file), readonly);
    list.declarations.forEach((d, i) => {
      if (!ts.isIdentifier(d.name)) {
        errors.push({ pos: d.getStart(file), message: "Desestruturação só vale dentro de função." });
        return;
      }
      const value = d.initializer;
      if (value) {
        const waits = hasAwait(value);
        if (waits || hasFunctionExpression(value)) {
          // um campo de classe não aceita `await`, e uma `function` anônima perderia o `this`
          rw.insert(value.getStart(file), `${waits ? "__initAsync(async " : "__init("}(__self: this = this) => (`);
          rw.insert(value.end, "))");
        }
      }
      const next = list.declarations[i + 1];
      if (next) rw.replace(commaAfter(d.end), next.getStart(file), `; ${readonly}`);
    });
    if (text[statement.end - 1] !== ";") rw.insert(statement.end, ";");
  }

  const wrapped = rw.apply();
  // o nome da base foi para o cabeçalho: um erro nele aponta para onde foi escrito
  const baseAt = wrapped.text.indexOf(opening) + opening.length;
  return {
    errors,
    pass: { ...wrapped, ...(info.base && { base: { at: baseAt, length: base.length, pos: info.base.pos } }) },
  };
}

/** Une as passadas do tradutor e do embrulho num só mapa de posições até o texto original. */
export function composeScript(translated: Rewritten, wrapped: WrappedPass): Rewritten {
  const { base } = wrapped;
  return {
    text: wrapped.text,
    toOriginal(pos: number): number {
      if (base && pos >= base.at && pos <= base.at + base.length) return base.pos + (pos - base.at);
      return translated.toOriginal(wrapped.toOriginal(pos));
    },
  };
}

/** Tipo do runtime (declarado fora das fontes do usuário e da lib padrão) com um destes nomes? */
function descendsFrom(checker: ts.TypeChecker, type: ts.Type, names: string[], seen = new Set<ts.Type>()): boolean {
  if (seen.has(type)) return false;
  seen.add(type);
  const symbol = type.getSymbol();
  const file = symbol?.declarations?.[0]?.getSourceFile().fileName;
  if (symbol && names.includes(symbol.name) && file && !file.startsWith(SRC) && !file.startsWith("/lib/")) return true;
  if (!symbol || !(symbol.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface))) return false;
  const declared = checker.getDeclaredTypeOfSymbol(symbol) as ts.InterfaceType;
  return checker.getBaseTypes(declared).some((base) => descendsFrom(checker, base, names, seen));
}

/** Base que não é objeto de exibição e declarações que colidem com membros herdados. */
export function checkScript(
  checker: ts.TypeChecker,
  file: ts.SourceFile,
  componentFile: string | undefined,
  report: (pos: number, message: string) => void,
): void {
  const node = file.statements.find(ts.isClassDeclaration);
  const heritage = node?.heritageClauses?.[0]?.types[0];
  if (!node || !heritage) return;
  const where = heritage.expression.getStart(file);
  if (isComponentClass(checker, node, componentFile)) {
    report(where, "Componentes React precisam de classe: envolva o arquivo em package { }.");
    return;
  }
  const base = checker.getTypeAtLocation(heritage);
  // base que não resolve: o diagnóstico do TypeScript já diz
  if (!base.getSymbol()) return;
  const written = heritage.expression.getText(file);
  const baseName = written === RUNTIME_BASE ? "Sprite" : written;
  if (!descendsFrom(checker, base, ["DisplayObject", "HtmlObject"])) {
    report(where, `${baseName} não é um objeto de exibição: o roteiro precisa estender Sprite, MovieClip, HtmlSprite...`);
    return;
  }
  for (const member of node.members) {
    if (!member.name || !ts.isIdentifier(member.name) || RUN_METHOD.test(member.name.text)) continue;
    const name = member.name.text;
    const inherited = base.getProperty(name)?.declarations?.[0];
    if (!inherited || inherited.getSourceFile().fileName.startsWith("/lib/")) continue;
    if (ts.getCombinedModifierFlags(inherited) & ts.ModifierFlags.Private) continue;
    if (ts.isMethodDeclaration(member)) {
      if (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Override) continue;
      report(member.name.getStart(file), `"${name}" já existe em ${baseName}: use "override function ${name}" ou outro nome.`);
    } else {
      report(member.name.getStart(file), `"${name}" já existe em ${baseName}: atribua sem "var" ou use outro nome.`);
    }
  }
}

/** Nomes de `var` declaradas dentro de blocos das instruções soltas (são locais delas). */
export function blockVariables(file: ts.SourceFile): Set<string> {
  const out = new Set<string>();
  const walk = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) out.add(node.name.text);
    ts.forEachChild(node, walk);
  };
  for (const node of file.statements) {
    if (!ts.isClassDeclaration(node)) continue;
    for (const m of node.members) {
      if (ts.isMethodDeclaration(m) && ts.isIdentifier(m.name) && RUN_METHOD.test(m.name.text)) m.body?.statements.forEach(walk);
    }
  }
  return out;
}
