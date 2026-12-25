/** Junta os módulos emitidos (e suas declarações) num único arquivo. */
import ts from "typescript";
import { SOURCE_EXT } from "./extension";
import { SHARED_DTS, SRC } from "./host";
import { HELPER_NAMES } from "./helpers";
import { joinMaps, type MappedPart, type Segment, type SourceMap } from "./sourcemap";

export interface ExternalImport {
  module: string;
  /** nome exportado, "default", "*" (namespace) ou "" (import só por efeito) */
  imported: string;
  local: string;
}

export interface EmittedModule {
  /** chave no registro, ex.: "game/Main" */
  key: string;
  code: string;
  dts: string;
  /** nomes exportados pelo módulo */
  exports: string[];
  /** o módulo declara a classe/interface com o nome do arquivo */
  definition: boolean;
  /** módulos que precisam existir antes da definição (herança, interfaces, estáticos) */
  requires: string[];
  /** nomes importados do runtime */
  runtime: string[];
  external: ExternalImport[];
  /** nomes importados de outros arquivos .sts → chave */
  local: Map<string, string>;
  /** nomes do runtime que só aparecem em tipos (vão para o `.d.ts`) */
  runtimeTypes: string[];
  map: MappedPart;
}

const simpleName = (key: string): string => key.slice(key.lastIndexOf("/") + 1);

export function exportedNames(file: ts.SourceFile): { names: string[]; definition: boolean; name: string } {
  const names = new Set<string>();
  const name = simpleName(file.fileName.replace(/\.tsx?$/, ""));
  let definition = false;
  for (const s of file.statements) {
    if (!(ts.canHaveModifiers(s) && ts.getModifiers(s)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))) continue;
    if ((ts.isClassDeclaration(s) || ts.isFunctionDeclaration(s)) && s.name) names.add(s.name.text);
    if ((ts.isClassDeclaration(s) || ts.isInterfaceDeclaration(s)) && s.name?.text === name) definition = true;
    if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name)) names.add(d.name.text);
    }
  }
  return { names: [...names], definition, name };
}

export function localImports(file: ts.SourceFile): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of file.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue;
    const path = s.moduleSpecifier.text;
    const bindings = s.importClause?.namedBindings;
    if (path.startsWith(SRC) && bindings && ts.isNamedImports(bindings)) {
      for (const e of bindings.elements) out.set(e.name.text, path.slice(SRC.length));
    }
  }
  return out;
}

/** Imports que ficam fora do bundle (bibliotecas), ignorando os que são só de tipo. */
export function externalImports(file: ts.SourceFile, checker: ts.TypeChecker, runtimeNames: Set<string>, runtimeModule: string): ExternalImport[] {
  const out: ExternalImport[] = [];
  for (const s of file.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue;
    const module = s.moduleSpecifier.text;
    if (module.startsWith(SRC)) continue;
    const clause = s.importClause;
    if (!clause) {
      out.push({ module, imported: "", local: "" });
      continue;
    }
    if (clause.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;
    const add = (imported: string, local: ts.Identifier): void => {
      // imports do runtime gerados pelo compilador já entram pela lista do runtime
      if (module === runtimeModule && imported === local.text && runtimeNames.has(local.text)) return;
      let symbol = checker.getSymbolAtLocation(local);
      if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
      const typeOnly = !!symbol && !!symbol.declarations?.length && !(symbol.flags & ts.SymbolFlags.Value);
      if (!typeOnly) out.push({ module, imported, local: local.text });
    };
    if (clause.name) add("default", clause.name);
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) add("*", bindings.name);
    else if (bindings) {
      for (const e of bindings.elements) if (!e.isTypeOnly) add((e.propertyName ?? e.name).text, e.name);
    }
  }
  return out;
}

/** Dependências avaliadas no momento da definição. */
export function eagerDependencies(file: ts.SourceFile): string[] {
  const imports = localImports(file);
  const out = new Set<string>();
  const collect = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isTypeNode(node)) {
      if (ts.isExpressionWithTypeArguments(node)) collect(node.expression);
      return;
    }
    if (ts.isIdentifier(node)) {
      const key = imports.get(node.text);
      if (key !== undefined) out.add(key);
    }
    ts.forEachChild(node, collect);
  };
  for (const s of file.statements) {
    if (ts.isImportDeclaration(s) || ts.isInterfaceDeclaration(s)) continue;
    if (ts.isClassDeclaration(s)) {
      s.heritageClauses?.forEach((h) => h.types.forEach((t) => collect(t.expression)));
      for (const m of s.members) {
        const isStatic = ts.isPropertyDeclaration(m) && ts.getCombinedModifierFlags(m) & ts.ModifierFlags.Static;
        if (isStatic && m.initializer) collect(m.initializer);
        if (ts.isClassStaticBlockDeclaration(m)) collect(m.body);
      }
    } else if (!ts.isFunctionDeclaration(s)) {
      collect(s);
    }
  }
  return [...out];
}

const count = (text: string): number => text.split("\n").length - 1;

/** Tira o `export` de um módulo emitido, levando junto as posições do mapa. */
function strip(source: string, segments: Segment[]): { code: string; segments: Segment[] } {
  const lines: string[] = [];
  /** linha original → nova linha e colunas retiradas do começo */
  const moved: ([line: number, cut: number] | undefined)[] = [];
  for (const text of source.split("\n")) {
    if (/^export \{\};?[ \t]*$/.test(text)) {
      moved.push(undefined);
      continue;
    }
    const cut = /^export (?=(async|class|function|var|const|let)\b)/.exec(text)?.[0].length ?? 0;
    moved.push([lines.length, cut]);
    lines.push(text.slice(cut));
  }
  return {
    code: lines.join("\n").trimEnd(),
    segments: segments.flatMap((s) => {
      const to = moved[s.line];
      return to ? [{ ...s, line: to[0], column: Math.max(0, s.column - to[1]) }] : [];
    }),
  };
}

const uses = (code: string, name: string): boolean => new RegExp(`(?<![\\w$."'])${name.replace(/\$/g, "\\$")}(?![\\w$"'])`).test(code);

export interface BundleOptions {
  format: "esm" | "iife";
  runtimeModule: string;
  globals: Record<string, string>;
  frameRate?: number;
  preferGlobals?: boolean;
}

export function bundle(
  modules: EmittedModule[],
  entry: string,
  { format, runtimeModule, globals, frameRate, preferGlobals }: BundleOptions,
): { code: string; missingGlobals: string[]; map: SourceMap } {
  const byKey = new Map(modules.map((m) => [m.key, m]));
  const ordered: EmittedModule[] = [];
  const seen = new Set<string>();
  const add = (m: EmittedModule): void => {
    if (seen.has(m.key)) return;
    seen.add(m.key);
    for (const key of m.requires) {
      const dep = byKey.get(key);
      if (dep) add(dep);
    }
    ordered.push(m);
  };
  modules.forEach(add);

  const runtime = new Set<string>();
  const stripped = ordered.map((m) => {
    const { code, segments } = strip(m.code, m.map.segments);
    for (const name of [...HELPER_NAMES, ...m.runtime]) if (uses(code, name)) runtime.add(name);
    if (m.definition) runtime.add("__registerClass");
    return { module: m, code, segments };
  });

  const reserved = new Set<string>([...runtime, "__m", "StageScript", ...Object.values(globals).map((g) => g.split(".")[0]!)]);
  const aliases = new Map<string, string>();
  const header: string[] = [];
  const missing = new Set<string>();
  function external(imp: ExternalImport): string {
    const id = `${imp.module}\0${imp.imported}`;
    let alias = aliases.get(id);
    if (alias !== undefined) return alias;
    const global = globals[imp.module] ?? (imp.module === runtimeModule ? "StageScript" : undefined);
    if (imp.imported === "") {
      aliases.set(id, "");
      if (format === "esm") header.push(`import ${JSON.stringify(imp.module)};`);
      return "";
    }
    alias = imp.local;
    for (let n = 2; reserved.has(alias); n++) alias = `${imp.local}_${n}`;
    reserved.add(alias);
    aliases.set(id, alias);
    const from = JSON.stringify(imp.module);
    if (format === "esm" && !(preferGlobals && imp.module !== runtimeModule && globals[imp.module])) {
      if (imp.imported === "*") header.push(`import * as ${alias} from ${from};`);
      else if (imp.imported === "default") header.push(`import ${alias} from ${from};`);
      else header.push(`import { ${imp.imported === alias ? alias : `${imp.imported} as ${alias}`} } from ${from};`);
    } else if (global === undefined) {
      missing.add(imp.module);
    } else if (imp.imported === "*") header.push(`const ${alias} = ${global};`);
    else if (imp.imported === "default") header.push(`const ${alias} = ${global}.default ?? ${global};`);
    else header.push(`const ${alias} = ${global}.${imp.imported};`);
    return alias;
  }

  /** linhas de cada bloco antes do código do módulo */
  const offsets: number[] = [];
  const body = stripped.map(({ module: m, code }) => {
    const bindings: string[] = [];
    for (const imp of m.external) {
      if (imp.local && !uses(code, imp.local)) continue;
      const alias = external(imp);
      if (alias !== imp.local) bindings.push(`const ${imp.local} = ${alias};`);
    }
    const name = simpleName(m.key);
    const tail: string[] = [];
    if (m.exports.includes(name)) tail.push(`__m[${JSON.stringify(m.key)}] = ${name};`);
    if (m.definition) tail.push(`__registerClass(${JSON.stringify(m.key.replace(/\//g, "."))}, ${name});`);
    offsets.push(2 + bindings.length);
    return `// ${m.key}${SOURCE_EXT}\n(() => {\n${[...bindings, code, ...tail].join("\n")}\n})();`;
  });

  const main = `__m[${JSON.stringify(entry)}]`;
  if (frameRate) {
    runtime.add("__frameRate");
    body.push(`__frameRate(${main}, ${Number(frameRate)});`);
  }
  const list = [...runtime].join(", ");
  /** o mapa do bundle: `before` é o que vem antes do primeiro bloco */
  const sourceMap = (before: string): SourceMap => {
    let line = count(before);
    return joinMaps(
      stripped.map(({ module: m, segments }, i) => {
        const part = { ...m.map, segments: segments.map((s) => ({ ...s, line: s.line + line + offsets[i]! })) };
        line += count(body[i]!) + 1;
        return part;
      }),
    );
  };
  if (format === "esm") {
    if (list) header.unshift(`import { ${list} } from ${JSON.stringify(runtimeModule)};`);
    const before = `${header.join("\n")}\nconst __m = {};\n`;
    const code = `${before}${body.join("\n")}\nexport default ${main};\n`;
    return { code, missingGlobals: [], map: sourceMap(before) };
  }
  if (list) header.unshift(`const { ${list} } = StageScript;`);
  const before = `(() => {\n"use strict";\n${header.join("\n")}\nconst __m = {};\n`;
  const code = `${before}${body.join("\n")}\nreturn ${main};\n})()\n`;
  return { code, missingGlobals: [...missing], map: sourceMap(before) };
}

/** Um único `.d.ts`: cada arquivo vira um namespace; a document class é o `default`. */
export function bundleDeclarations(modules: EmittedModule[], entry: string, runtimeModule: string): string {
  const namespace = (key: string): string => "__" + key.replace(/\//g, "_");
  const header: string[] = [];
  const externals = new Map<string, string>();
  const external = (module: string): string => {
    let alias = externals.get(module);
    if (!alias) {
      externals.set(module, (alias = `__ext${externals.size}`));
      header.push(`import * as ${alias} from ${JSON.stringify(module)};`);
    }
    return alias;
  };
  const blocks = modules.map((m) => {
    const text = m.dts
      .replace(/^import [^\n]*\n/gm, "")
      .replace(/^export \{\};?[ \t]*\n?/gm, "")
      .replace(/^(export )?declare /gm, "$1")
      .replace(/__As<typeof [\w.]+>/g, "any")
      .trimEnd();
    const aliases: string[] = [];
    for (const [name, key] of m.local) if (uses(text, name)) aliases.push(`import ${name} = ${namespace(key)}.${name.includes("$q$") ? simpleName(key) : name};`);
    for (const name of [...m.runtime, ...m.runtimeTypes]) if (uses(text, name)) aliases.push(`import ${name} = ${external(runtimeModule)}.${name};`);
    if (uses(text, "Dictionary")) aliases.push(`import Dictionary = ${external(runtimeModule)}.Dictionary;`);
    for (const imp of m.external) {
      if (!imp.local || !uses(text, imp.local)) continue;
      const source = external(imp.module);
      aliases.push(`import ${imp.local} = ${imp.imported === "*" ? source : `${source}.${imp.imported}`};`);
    }
    const inner = [...aliases, text].join("\n").replace(/^/gm, "  ");
    return `declare namespace ${namespace(m.key)} {\n${inner}\n}`;
  });

  const names = new Map<string, number>();
  for (const m of modules) names.set(simpleName(m.key), (names.get(simpleName(m.key)) ?? 0) + 1);
  const exported = modules
    .filter((m) => names.get(simpleName(m.key)) === 1 && (m.definition || m.exports.includes(simpleName(m.key))))
    .map((m) => `export import ${simpleName(m.key)} = ${namespace(m.key)}.${simpleName(m.key)};`);
  return `${header.join("\n")}\n${SHARED_DTS}${blocks.join("\n")}\n${exported.join("\n")}\nexport default ${simpleName(entry)};\n`;
}
