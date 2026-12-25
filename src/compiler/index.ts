/** Compilador `.sts` (sintaxe ActionScript 3) → JavaScript, sobre a Compiler API do TypeScript. */
import ts from "typescript";
import {
  stagescriptEquivalent,
  isReusablePackage,
  isRuntimeName,
  missingPackageMessage,
  scan,
  translate,
  type Scanned,
} from "./translate";
import { createEnvironment, runtimeExports, SRC, type Environment } from "./host";
import { isDictionary, resolveKeys, resolveScope } from "./scope";
import { as3Transformer } from "./transformers";
import { originalNames, renamePrivates } from "./privates";
import { qualifyNames } from "./qualified";
import { declareComponentProps } from "./components";
import { jsonTables } from "./json";
import {
  blockVariables,
  checkScript,
  composeScript,
  RUNTIME_BASE,
  isClassName,
  isScript,
  scriptSuffix,
  suggestedName,
  wrapScript,
} from "./script";
import {
  bundle,
  bundleDeclarations,
  eagerDependencies,
  exportedNames,
  externalImports,
  localImports,
  type EmittedModule,
} from "./bundle";
import { HELPER_NAMES } from "./helpers";
import { isImplicit, OPTIONAL_IMPORTS, topLevelNames, usedNames } from "./implicit";
import { composeMap } from "./sourcemap";
import { extensionMessage, isSource, SOURCE_EXT, stripExtension } from "./extension";
import type { Rewritten } from "./rewriter";

export interface Diagnostic {
  file: string;
  line: number;
  column: number;
  message: string;
  severity: "error" | "warning";
}

export interface CompileOptions {
  entry: string;
  readFile: (path: string) => string | undefined;
  typeFiles: Record<string, string>;
  runtimeModule?: string;
  format: "esm" | "iife";
  typeCheck?: boolean;
  /** pacotes AS3 → módulos JS: `{ three: "three", lodash: { module: "lodash", default: true } }` */
  packages?: Record<string, string | { module: string; default?: boolean }>;
  /** serve `node_modules/**` (`.d.ts`, `package.json`) para a resolução de tipos */
  resolveTypeFile?: (path: string) => string | undefined;
  /** módulo externo → variável global, para o formato `iife` */
  globals?: Record<string, string>;
  /** `.sts` compilados mesmo sem ninguém importar (getDefinitionByName), relativos à raiz */
  sources?: string[];
  /** em `esm`, módulos listados em `globals` também saem da variável global (loader da página) */
  preferGlobals?: boolean;
  /** taxa de quadros padrão da document class (vem do sts.config.json) */
  frameRate?: number;
  /** devolve também `dts` */
  declarations?: boolean;
}

export interface CompileResult {
  code: string;
  diagnostics: Diagnostic[];
  files: string[];
  dts?: string;
  /** source map (v3) de `code`; `sources` são os caminhos de `files` */
  map?: string;
}

/** Nomes qualificados importados por um fonte `.sts` (inclui curingas como `game.*`). */
export function parseImports(source: string): string[] {
  return [...new Set(scan(source).imports.map((i) => i.name))];
}

interface Unit {
  path: string; // "game/Main.sts"
  key: string; // "game/Main"
  /** nome do arquivo no programa do TypeScript (`.tsx` quando há marcação) */
  virtual: string;
  scanned: Scanned;
  /** texto original do `.sts` */
  source: string;
  /** nomes importados do runtime */
  runtime: string[];
  /** nomes do runtime usados sem `import` */
  implicit: Set<string>;
  /** arquivo sem `package`: compila como roteiro */
  script: boolean;
  passes: Rewritten[];
}

/** Nomes do runtime que o AS3 oferece sem `import`. */
const TOP_LEVEL = new Set(["getTimer", "ArgumentError", "DefinitionError", "SecurityError", "VerifyError"]);

const virtualPath = (key: string, jsx: boolean): string => `${SRC}${key}.ts${jsx ? "x" : ""}`;

/** As classes de `stagescript.react.*` vêm do módulo `stagescript/react`, não do barril. */
const REACT_PACKAGE = "stagescript.react";
/** Classes de outros pacotes que moram numa entrada separada: só entram se importadas pelo nome. */
const CLASS_ENTRIES: Record<string, string> = { "stagescript.net.SignalRClient": "signalr" };

export function compileProject(options: CompileOptions): CompileResult {
  const runtimeModule = options.runtimeModule ?? "stagescript";
  const env = createEnvironment({ ...options, runtimeModule });
  const diagnostics: Diagnostic[] = [];
  const failed = (): boolean => diagnostics.some((d) => d.severity === "error");
  const entry = options.entry.replace(/^(\.?\/)+/, "");
  const unknown = [entry, ...(options.sources ?? [])].filter((file) => !isSource(file));
  if (unknown.length) {
    for (const file of unknown) diagnostics.push({ file, line: 1, column: 1, message: extensionMessage(file), severity: "error" });
    return { code: "", diagnostics, files: [] };
  }
  const units = load(entry, options, env, runtimeModule, diagnostics);
  const files = units.map((u) => u.path);
  if (failed()) return { code: "", diagnostics, files };

  const sources = new Map(units.map((u) => [u.virtual, u.passes[u.passes.length - 1]!.text]));
  let program = env.createProgram(sources);

  /** nomes originais de privados renomeados */
  const privates = new Set<string>();
  const report = (unit: Unit, position: number, message: string): void => {
    let pos = position;
    for (let i = unit.passes.length - 1; i >= 0; i--) pos = unit.passes[i]!.toOriginal(pos);
    diagnostics.push({ file: unit.path, ...location(unit.source, pos), message: originalNames(message, privates), severity: "error" });
  };
  const flatten = (d: ts.Diagnostic): string => ts.flattenDiagnosticMessageText(d.messageText, "\n");

  for (const unit of units) {
    const file = program.getSourceFile(unit.virtual)!;
    for (const d of program.getSyntacticDiagnostics(file)) report(unit, d.start ?? 0, flatten(d));
  }
  if (failed()) return { code: "", diagnostics, files };

  const componentChecker = program.getTypeChecker();
  for (const unit of units) {
    if (!unit.script) continue;
    checkScript(componentChecker, program.getSourceFile(unit.virtual)!, env.componentFile(), (position, message) =>
      report(unit, position, message),
    );
  }
  if (failed()) return { code: "", diagnostics, files };

  // this/Classe. implícitos e casts; privados que colidem; chaves de Dictionary, já com os tipos resolvidos
  const update = (passes: (unit: Unit, file: ts.SourceFile) => Rewritten | undefined): void => {
    let rewritten = false;
    for (const unit of units) {
      const path = unit.virtual;
      const pass = passes(unit, program.getSourceFile(path)!);
      if (pass) {
        unit.passes.push(pass);
        sources.set(path, pass.text);
        rewritten = true;
      }
    }
    if (rewritten) program = env.createProgram(sources, program);
  };
  let checker = program.getTypeChecker();
  update((_, file) => resolveScope(checker, file));
  checker = program.getTypeChecker();
  const renames = renamePrivates(
    checker,
    units.map((u) => ({ file: program.getSourceFile(u.virtual)!, key: u.key })),
  );
  for (const pass of renames.values()) for (const [, name] of pass.text.matchAll(/([\w$]+?)\$p\$/g)) privates.add(name!);
  update((_, file) => renames.get(file));
  checker = program.getTypeChecker();
  update((_, file) => resolveKeys(checker, file));
  checker = program.getTypeChecker();
  update((unit, file) => declareComponentProps(checker, file, env.componentFile(), (position, message) => report(unit, position, message)));
  if (failed()) return { code: "", diagnostics, files };

  if (options.typeCheck !== false) {
    for (const unit of units) {
      const file = program.getSourceFile(unit.virtual)!;
      const blocks = unit.script ? blockVariables(file) : undefined;
      for (const d of program.getSemanticDiagnostics(file)) {
        if (ignored(d, program.getTypeChecker())) continue;
        let message = flatten(d);
        const missing = d.code === 2304 ? /^Cannot find name '([\w$]+)'/.exec(message)?.[1] : undefined;
        if (missing && blocks?.has(missing)) message += ` Declare \`${missing}\` fora do bloco.`;
        const optional = d.code === 2304 || d.code === 2552 ? /^Cannot find name '(\w+)'/.exec(message)?.[1] : undefined;
        if (optional && Object.hasOwn(OPTIONAL_IMPORTS, optional)) message += ` Falta \`import ${OPTIONAL_IMPORTS[optional]};\`.`;
        report(unit, d.start ?? 0, message);
      }
    }
  }

  const finalChecker = program.getTypeChecker();
  const byFile = new Map(units.map((u) => [program.getSourceFile(u.virtual)!, u]));
  const tables = jsonTables(
    finalChecker,
    [...byFile].map(([file, u]) => ({ file, key: u.key })),
    (file, position, message) => report(byFile.get(file)!, position, message),
  );
  if (failed()) return { code: "", diagnostics, files };
  const scripts = new Map(units.filter((u) => u.script).map((u) => [u.virtual, scriptSuffix(u.key)]));
  const transformer = as3Transformer(finalChecker, env.componentFile(), tables, scripts);
  const modules: EmittedModule[] = units.map((unit) => {
    const file = program.getSourceFile(unit.virtual)!;
    let code = "";
    let dts = "";
    let tsMap = "";
    program.emit(
      file,
      (name, text) => {
        // os metadados não vão para a saída: um antes de `export` quebraria o bundle
        const clean = text.replace(/\/\*@sts \{.*?\}\*\/[ \t]*/g, "");
        // as instruções soltas de um roteiro são internas
        if (name.endsWith(".d.ts")) dts = clean.replace(/^[ \t]*private __sts\$[^\n]*\n/gm, "");
        else if (name.endsWith(".js")) code = clean.replace(/^\/\/# sourceMappingURL=.*$\n?/m, "");
        else if (name.endsWith(".map")) tsMap = text;
      },
      undefined,
      false,
      { before: [transformer] },
    );
    const exported = exportedNames(file);
    const implicit = usedNames(finalChecker, file, code, unit.implicit);
    const runtime = [...unit.runtime, ...implicit.values];
    return {
      key: unit.key,
      code,
      dts,
      exports: exported.names,
      definition: exported.definition,
      requires: eagerDependencies(file),
      runtime,
      runtimeTypes: implicit.types,
      external: externalImports(file, finalChecker, new Set([...unit.runtime, ...unit.implicit]), runtimeModule),
      local: localImports(file),
      map: {
        source: unit.path,
        content: unit.source,
        segments: tsMap ? composeMap(tsMap, file.text, unit.source, unit.passes) : [],
      },
    };
  });

  // caminhos relativos passam a partir da pasta do arquivo de entrada, onde fica o módulo gerado
  const entryDirectory = entry.slice(0, entry.lastIndexOf("/") + 1);
  for (const module of modules) {
    for (const imp of module.external) imp.module = fromEntry(imp.module, entryDirectory);
  }

  const main = modules[0]!;
  if (!main.exports.includes(main.key.slice(main.key.lastIndexOf("/") + 1))) {
    const name = main.key.slice(main.key.lastIndexOf("/") + 1);
    diagnostics.push({ file: entry, line: 1, column: 1, message: `O arquivo de entrada deve declarar a classe pública "${name}".`, severity: "error" });
  }
  const output = bundle(modules, main.key, { format: options.format, runtimeModule, globals: options.globals ?? {}, frameRate: options.frameRate, preferGlobals: options.preferGlobals });
  for (const module of output.missingGlobals) {
    diagnostics.push({
      file: entry,
      line: 1,
      column: 1,
      message: `O formato iife precisa saber o global do módulo externo "${module}": informe globals: { "${module}": "NomeGlobal" } ou use format "esm".`,
      severity: "error",
    });
  }
  const result: CompileResult = { code: output.missingGlobals.length ? "" : output.code, diagnostics, files };
  if (result.code) result.map = JSON.stringify(output.map);
  if (options.declarations) result.dts = bundleDeclarations(modules, main.key, runtimeModule);
  return result;
}

function location(source: string, pos: number): { line: number; column: number } {
  const before = source.slice(0, pos).split("\n");
  return { line: before.length, column: before[before.length - 1]!.length + 1 };
}

/** Diagnósticos do TS que não são erros em AS3. */
function ignored(d: ts.Diagnostic, checker: ts.TypeChecker): boolean {
  // 2352: asserção "sem sobreposição" (`as`); 2367: comparação "sem intenção"
  if (d.code === 2352 || d.code === 2367) return true;
  // 2358: operando esquerdo de `is` pode ser primitivo
  if (d.code === 2358) return true;
  // 2538: objeto como chave de Dictionary
  if (d.code === 2538 && d.file) {
    let found = false;
    const visit = (n: ts.Node): void => {
      if (ts.isElementAccessExpression(n) && isDictionary(checker, n.expression)) found = true;
      ts.forEachChild(n, visit);
    };
    visit(d.file);
    return found;
  }
  return false;
}

/** Nomes exportados que um `import` ES pede (incluindo `alias.X` de um namespace). */
function esNames(statement: string, scanned: Scanned): string[] {
  const node = ts.createSourceFile("import.ts", statement, ts.ScriptTarget.ES2022, false).statements[0];
  if (!node || !ts.isImportDeclaration(node)) return [];
  const bindings = node.importClause?.namedBindings;
  if (!bindings) return [];
  if (ts.isNamedImports(bindings)) return bindings.elements.map((e) => (e.propertyName ?? e.name).text);
  const alias = bindings.name.text;
  return scanned.tokens.flatMap((t, i, all) =>
    t.text === alias && all[i + 1]?.text === "." && /^[A-Za-z_$]/.test(all[i + 2]?.text ?? "") ? [all[i + 2]!.text] : [],
  );
}

/** Carrega o arquivo de entrada e, transitivamente, as classes que ele usa. */
function load(
  entry: string,
  options: CompileOptions,
  env: Environment,
  runtimeModule: string,
  diagnostics: Diagnostic[],
): Unit[] {
  const exports = runtimeExports(env, runtimeModule);
  const sources = new Map<string, string | undefined>();
  const read = (path: string): string | undefined => {
    if (!sources.has(path)) sources.set(path, options.readFile(path));
    return sources.get(path);
  };
  const units: Unit[] = [];
  const queued = new Set<string>([entry]);
  const queue = [entry];
  const enqueue = (path: string): void => {
    if (!queued.has(path)) {
      queued.add(path);
      queue.push(path);
    }
  };
  const helpers = new Set<string>(HELPER_NAMES);
  const packages = Object.entries(options.packages ?? {}).sort((a, b) => b[0].length - a[0].length);
  const typed = new Map<string, boolean>();
  const hasTypes = (module: string, names: string[], path: string, pos: number): boolean => {
    let result = typed.get(module);
    if (result === undefined) {
      typed.set(module, (result = env.hasTypes(module)));
      if (!result) {
        diagnostics.push({
          file: path,
          ...location(read(path)!, pos),
          message: `Módulo "${module}" sem declarações de tipo: tratado como any.`,
          severity: "warning",
        });
      }
    }
    if (!result) env.declareUntyped(module, names);
    return result;
  };

  /** erro numa posição do texto original do arquivo */
  const report = (file: string, pos: number, message: string): void => {
    diagnostics.push({ file, ...location(read(file)!, pos), message, severity: "error" });
  };

  options.sources?.forEach((path) => enqueue(path.replace(/^(\.?\/)+/, "")));

  for (let n = 0; n < queue.length; n++) {
    const path = queue[n]!;
    const source = read(path);
    if (source === undefined) {
      diagnostics.push({ file: path, line: 1, column: 1, message: `Arquivo não encontrado: ${path}`, severity: "error" });
      continue;
    }
    const original = scan(source);
    original.tokens.forEach((t, i, all) => {
      // metadado antes de um membro (não um array literal com uma chamada)
      const metadata = t.text === "[" && all[i + 1]?.text === "Embed" && all[i + 2]?.text === "(";
      if (metadata && [undefined, "{", "}", ";", "]"].includes(all[i - 1]?.text)) {
        const message = "[Embed] não é suportado; use Loader/Library";
        diagnostics.push({ file: path, ...location(source, t.start), message, severity: "warning" });
      }
    });
    const inline = qualifyNames(source, original, { exists: (file) => read(file) !== undefined, runtime: exports });
    for (const e of inline.errors) report(path, e.pos, e.message);
    const scanned = scan(inline.pass?.text ?? source);
    const key = stripExtension(path);
    const directory = path.slice(0, path.lastIndexOf("/") + 1);
    const script = isScript(scanned.tokens);
    const className = key.slice(directory.length);
    if (script && !isClassName(className)) {
      const example = `${suggestedName(className)}${path.slice(key.length)}`;
      const message = `"${className}" não pode ser nome de classe: renomeie o arquivo (ex.: ${example}).`;
      diagnostics.push({ file: path, line: 1, column: 1, message, severity: "error" });
      continue;
    }
    const imported = new Set<string>();
    const runtime: string[] = [];
    const implicit = new Set<string>();
    const wildcards: string[] = [];
    /** nomes locais vindos de módulos sem tipos */
    const untypedNames = new Set<string>();
    let runtimeWildcard = false;

    const addRuntime = (name: string): string => {
      if (imported.has(name)) return "";
      imported.add(name);
      if (helpers.has(name)) return "";
      runtime.push(name);
      return `import { ${name} } from ${JSON.stringify(runtimeModule)};`;
    };
    const addUser = (name: string, file: string, exported = name): string => {
      if (imported.has(name)) return "";
      imported.add(name);
      enqueue(file);
      const binding = name === exported ? name : `${exported} as ${name}`;
      return `import { ${binding} } from ${JSON.stringify(SRC + stripExtension(file))};`;
    };
    /** `import pacote.Nome;` de um pacote mapeado para um módulo JS. */
    const addExternal = (qualified: string, pos: number): string | undefined => {
      const found = packages.find(([name]) => qualified.startsWith(name + "."));
      if (!found) return undefined;
      const [pkg, target] = found;
      const { module, default: isDefault = false } = typeof target === "string" ? { module: target } : target;
      const rest = qualified.slice(pkg.length + 1);
      const last = rest === "*" ? pkg.slice(pkg.lastIndexOf(".") + 1) : rest;
      if (imported.has(last)) return "";
      imported.add(last);
      // em `pacote.*` sem tipos, os membros usados como `alias.X` são os nomes a declarar
      const names =
        rest !== "*"
          ? [isDefault ? "default" : last]
          : scanned.tokens.flatMap((t, i, all) =>
              t.text === last && all[i + 1]?.text === "." && /^[A-Za-z_$]/.test(all[i + 2]?.text ?? "") ? [all[i + 2]!.text] : [],
            );
      if (!hasTypes(module, names, path, inline.pass?.toOriginal(pos) ?? pos)) untypedNames.add(last);
      const from = JSON.stringify(module);
      if (isDefault) return `import ${last} from ${from};`;
      return rest === "*" ? `import * as ${last} from ${from};` : `import { ${last} } from ${from};`;
    };

    for (const es of scanned.esImports) {
      const names = esNames(scanned.source.slice(es.start, es.end), scanned);
      const relative = relativeModule(es.module, directory);
      // um caminho relativo (`./Botao`) não tem tipos para o compilador: entra como `any`, sem aviso
      if (relative) env.declareUntyped(relative, names);
      const known = !relative && hasTypes(es.module, names, path, inline.pass?.toOriginal(es.start) ?? es.start);
      for (const name of es.locals) {
        imported.add(name);
        if (!known) untypedNames.add(name);
      }
    }

    const importText = scanned.imports.map((im) => {
      const external = addExternal(im.name, im.start);
      if (external !== undefined) return external;
      const parts = im.name.split(".");
      const last = parts.pop()!;
      const replacement = stagescriptEquivalent(im.name);
      const own = isReusablePackage(im.name) && last !== "*" && read([...parts, last].join("/") + SOURCE_EXT) !== undefined;
      if (replacement && !own) {
        report(path, inline.pass?.toOriginal(im.start) ?? im.start, missingPackageMessage(im.name, replacement));
        return "";
      }
      const isRuntime = isRuntimeName(im.name);
      if (last === "*") {
        if (parts.join(".") === REACT_PACKAGE) {
          report(path, inline.pass?.toOriginal(im.start) ?? im.start, `Importe as classes de ${REACT_PACKAGE} uma a uma (sem \`*\`).`);
        } else if (isRuntime) runtimeWildcard = true;
        else wildcards.push(parts.map((p) => p + "/").join(""));
        return "";
      }
      const entry = parts.join(".") === REACT_PACKAGE ? "react" : CLASS_ENTRIES[im.name];
      if (entry) {
        if (imported.has(last)) return "";
        imported.add(last);
        return `import { ${last} } from ${JSON.stringify(`${runtimeModule}/${entry}`)};`;
      }
      if (isRuntime) return addRuntime(last);
      const file = [...parts, last].join("/") + SOURCE_EXT;
      if (read(file) === undefined) {
        report(path, inline.pass?.toOriginal(im.start) ?? im.start, `Classe importada não encontrada: ${im.name} (${file})`);
        return "";
      }
      return addUser(last, file);
    });

    // nomes qualificados usados no código, e classes usadas sem import: mesmo pacote, curingas, raiz e runtime
    let prelude = "";
    for (const ref of inline.references) {
      if (ref.file) prelude += addUser(ref.local, ref.file, ref.name);
      else if (ref.local === ref.name) prelude += addRuntime(ref.name);
      else if (!imported.has(ref.local)) {
        imported.add(ref.local);
        prelude += `import { ${ref.name} as ${ref.local} } from ${JSON.stringify(runtimeModule)};`;
      }
    }
    // o próprio arquivo e o que ele declara no topo vencem o runtime
    const reserved = topLevelNames(scanned.tokens).add(className);
    for (const name of scanned.identifiers) {
      if (scanned.declared.has(name) || imported.has(name) || helpers.has(name)) continue;
      const candidate = [directory, ...wildcards, ""]
        .map((d) => `${d}${name}${SOURCE_EXT}`)
        .find((file) => file !== path && /^[A-Za-z_$]/.test(name) && read(file) !== undefined);
      if (candidate) prelude += addUser(name, candidate);
      else if (exports.has(name) && (runtimeWildcard || TOP_LEVEL.has(name))) prelude += addRuntime(name);
      else if (exports.has(name) && isImplicit(name) && !reserved.has(name)) {
        imported.add(name);
        implicit.add(name);
        prelude += `import { ${name} } from ${JSON.stringify(runtimeModule)};`;
      }
    }

    const result = () =>
      translate(scanned, {
        prelude,
        importText,
        typeOnly: (name) => exports.get(name) === false,
        untypedBase: (name) => untypedNames.has(name),
        moduleName: (module) => relativeModule(module, directory),
        script,
      });
    // roteiro sem `extends`: a base é o `Sprite` do runtime, mesmo que o projeto tenha outro
    let defaultBase = "Sprite";
    if (script && !result().base) {
      const own = [directory, ...wildcards, ""].map((d) => `${d}Sprite${SOURCE_EXT}`).find((file) => file !== path && read(file) !== undefined);
      if (imported.has("Sprite") ? runtime.includes("Sprite") : !own) prelude += addRuntime("Sprite");
      else {
        defaultBase = RUNTIME_BASE;
        prelude += `import { Sprite as ${RUNTIME_BASE} } from ${JSON.stringify(runtimeModule)};`;
      }
      if (className === "Sprite") {
        diagnostics.push({ file: path, line: 1, column: 1, message: `O roteiro "Sprite" estenderia a si mesmo: renomeie o arquivo.`, severity: "error" });
      }
    }

    // marcação vira `__h(...)`, de `stagescript/react`
    if (scanned.hasJsx) prelude += `import { __h, __Fragment } from ${JSON.stringify(`${runtimeModule}/react`)};`;

    const translated = result();
    for (const e of translated.errors) {
      const pos = inline.pass ? inline.pass.toOriginal(e.pos) : e.pos;
      diagnostics.push({ file: path, ...location(source, pos), message: e.message, severity: "error" });
    }
    let last: Rewritten = translated;
    if (script) {
      const info = { name: className, suffix: scriptSuffix(key), base: translated.base, defaultBase, overrides: translated.overrides, jsx: scanned.hasJsx };
      const wrapped = wrapScript(translated.text, info);
      if (wrapped) {
        last = composeScript(translated, wrapped.pass);
        for (const e of wrapped.errors) {
          const pos = translated.toOriginal(e.pos);
          diagnostics.push({ file: path, ...location(source, inline.pass ? inline.pass.toOriginal(pos) : pos), message: e.message, severity: "error" });
        }
      }
    }
    units.push({ path, key, virtual: virtualPath(key, scanned.hasJsx), scanned, source, runtime, implicit, script, passes: inline.pass ? [inline.pass, last] : [last] });
  }
  return units;
}

/** Marca de um import relativo dentro do compilador: o resto é o caminho a partir da raiz das fontes. */
const RELATIVE = "__rel__/";

/** `./x` ou `../x` escrito num arquivo da pasta `directory` → nome não relativo, único no projeto. */
function relativeModule(module: string, directory: string): string | undefined {
  if (!/^\.\.?(\/|$)/.test(module)) return undefined;
  const parts: string[] = [];
  for (const part of (directory + module).split("/")) {
    if (part === "." || part === "") continue;
    if (part === ".." && parts.length && parts[parts.length - 1] !== "..") parts.pop();
    else parts.push(part);
  }
  return RELATIVE + parts.join("/");
}

function fromEntry(module: string, entryDirectory: string): string {
  if (!module.startsWith(RELATIVE)) return module;
  const from = entryDirectory.split("/").filter(Boolean);
  const to = module.slice(RELATIVE.length).split("/");
  while (from.length && to.length && from[0] === to[0]) {
    from.shift();
    to.shift();
  }
  const path = [...from.map(() => ".."), ...to].join("/");
  return path.startsWith("..") ? path : `./${path}`;
}
