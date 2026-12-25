/** CompilerHost em memória, resolução de módulos e declarações ambientes dos helpers. */
import ts from "typescript";

export const SRC = "/src/";
/** Entradas do pacote fora do barril principal. */
const SEPARATE_ENTRIES = ["react", "signalr"];
const LIB = "/lib/";
const TYPES = "/types/";
export const HELPERS_FILE = `${TYPES}__stagescript_helpers.d.ts`;
const UNTYPED_FILE = `${TYPES}__stagescript_untyped.d.ts`;

export const SHARED_DTS = `type int = number;
type uint = number;
type __Fn = (...args: any[]) => any;
type __Object = any;
interface __Interface<T> { new (...args: any[]): T; prototype: T }
`;

const HELPERS_DTS = `${SHARED_DTS}
interface __IntCast { (value?: any): number; readonly MIN_VALUE: number; readonly MAX_VALUE: number; readonly __int: true }
interface __UintCast { (value?: any): number; readonly MIN_VALUE: number; readonly MAX_VALUE: number; readonly __uint: true }
declare var int: __IntCast;
declare var uint: __UintCast;
type __As<T> = T extends __IntCast | __UintCast ? number
  : T extends NumberConstructor ? number
  : T extends StringConstructor ? string
  : T extends BooleanConstructor ? boolean
  : T extends ObjectConstructor ? any
  : T extends ArrayConstructor ? any[]
  : T extends FunctionConstructor ? __Fn
  : T extends { prototype: infer P } ? P : any;
declare function __init<T>(value: () => T): T;
declare function __initAsync<T>(value: () => Promise<T>): T;
declare function __interface(name: string, parents?: any[]): any;
declare function __implements(cls: any, interfaces: any[]): void;
declare function __registerClass(name: string, definition: any): void;
declare function __getDefinitionByName(name: string): any;
declare function __cast<T>(type: T, value: any): __As<T>;
declare function __values<T = any>(obj: any): T[];
declare function __keys<T = any>(obj: any): T[];
declare function __numkeys<T = number>(obj: any): T[];
declare function __vector<T>(fill: any, length?: number, fixed?: boolean): T[];
declare function __toVector<T>(value: any): T[];
declare function __key(key: any): any;
declare function __fixed(array: any): any;
declare function __setFixed(array: any, fixed: boolean): boolean;
declare function __setLength(array: any, length: number, fill?: any): number;
declare function __removeAt(target: any, ...args: any[]): any;
declare function __insertAt(target: any, ...args: any[]): any;
declare function __sort(target: any, ...args: any[]): any;
declare function __sortOn(target: any, ...args: any[]): any;
declare function __dkey(target: any, key: any): any;
declare function __am(target: any, name: string): any;
declare function __pk(target: any, renamed: string, name: string): any;
declare function __errorId<T>(error: T, id: number): T;
interface __ClassRef extends Function { prototype: any }
declare var Class: __ClassRef;
interface Array<T> {
  sort(sortOptions: number): any;
  sort(compare: (a: T, b: T) => number, sortOptions: number): any;
  sortOn(fieldName: string | string[], options?: number | number[]): any;
  removeAt(index: number): T;
  insertAt(index: number, element: T): void;
  fixed: boolean;
}
interface ArrayConstructor {
  readonly CASEINSENSITIVE: number;
  readonly DESCENDING: number;
  readonly UNIQUESORT: number;
  readonly RETURNINDEXEDARRAY: number;
  readonly NUMERIC: number;
}
interface Error { errorID: number; getStackTrace(): string }
interface ErrorConstructor { new (message: string, id: number): Error; (message: string, id: number): Error }
interface TypeErrorConstructor { new (message: string, id: number): TypeError }
interface RangeErrorConstructor { new (message: string, id: number): RangeError }
interface ReferenceErrorConstructor { new (message: string, id: number): ReferenceError }
declare function trace(...args: any[]): void;
declare class Dictionary { constructor(weakKeys?: boolean); [key: string]: any }
`;

const libCache = new Map<string, ts.SourceFile>();

export interface Environment {
  /** arquivos de declaração do chamador (fora os lib.*) */
  declarations: string[];
  /** arquivo `.d.ts` que é o próprio módulo do runtime (ausente quando ele é um `declare module`) */
  runtimeFile?: string;
  /** arquivo que declara o `Component` de `stagescript/react` neste projeto */
  componentFile(): string | undefined;
  content(path: string): string | undefined;
  /** Há tipos para o módulo externo? */
  hasTypes(module: string): boolean;
  /** Declara nomes (exportados) de um módulo sem tipos como `any`, valor e tipo. */
  declareUntyped(module: string, names: string[]): void;
  createProgram(sources: Map<string, string>, old?: ts.Program): ts.Program;
}

export interface EnvironmentOptions {
  typeFiles: Record<string, string>;
  runtimeModule: string;
  resolveTypeFile?: (path: string) => string | undefined;
  declarations?: boolean;
}

export function createEnvironment({ typeFiles, runtimeModule, resolveTypeFile, declarations }: EnvironmentOptions): Environment {
  const files = new Map<string, string>([[HELPERS_FILE, HELPERS_DTS]]);
  const declared: string[] = [];
  const libs: string[] = [];
  for (const [key, content] of Object.entries(typeFiles)) {
    const base = key.slice(key.lastIndexOf("/") + 1);
    if (/^lib(\..+)?\.d\.ts$/.test(base)) {
      files.set(LIB + base, content);
      libs.push(base);
    } else {
      const path = TYPES + key.replace(/^(\.?\/)+/, "");
      files.set(path, content);
      // `stagescript/react` e `stagescript/signalr` só entram no programa de quem os importa
      if (!SEPARATE_ENTRIES.some((entry) => path.startsWith(`${TYPES}${runtimeModule}/${entry}/`))) declared.push(path);
    }
  }
  const wanted = ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"].filter((l) => libs.includes(l));

  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: false,
    noImplicitAny: false,
    strictNullChecks: false,
    esModuleInterop: true,
    types: [],
    // só vale para os `.sts` com marcação (virtuais `.tsx`)
    jsx: ts.JsxEmit.React,
    jsxFactory: "__h",
    jsxFragmentFactory: "__Fragment",
    lib: wanted,
    noLib: wanted.length === 0,
    skipLibCheck: true,
    declaration: !!declarations,
    // o mapa não muda o código emitido (o comentário `sourceMappingURL` é retirado)
    sourceMap: true,
  };

  const runtimeFile = [`${runtimeModule}.d.ts`, `${runtimeModule}/index.d.ts`, `node_modules/${runtimeModule}/index.d.ts`]
    .map((p) => TYPES + p)
    .find((p) => files.has(p));

  /** arquivo do pacote de tipos que responde por um módulo do próprio StageScript */
  const ownModule = (name: string): string | undefined => {
    if (name === runtimeModule) return runtimeFile;
    const entry = SEPARATE_ENTRIES.find((e) => name === `${runtimeModule}/${e}`);
    const file = `${TYPES}${name}/index.d.ts`;
    return entry && files.has(file) ? file : undefined;
  };

  const external = new Map<string, string | undefined>();
  const untyped = new Map<string, Set<string>>();

  function content(path: string): string | undefined {
    const own = files.get(path);
    if (own !== undefined || !resolveTypeFile || !path.includes("/node_modules/")) return own;
    if (!external.has(path)) external.set(path, resolveTypeFile(path.slice(1)));
    return external.get(path);
  }

  function resolve(name: string, containingFile: string, read: (f: string) => string | undefined) {
    return ts.resolveModuleName(name, containingFile, options, { fileExists: (f) => read(f) !== undefined, readFile: read })
      .resolvedModule;
  }

  function createProgram(sources: Map<string, string>, old?: ts.Program): ts.Program {
    const read = (name: string): string | undefined => sources.get(name) ?? content(name);
    const host: ts.CompilerHost = {
      getSourceFile(fileName, languageVersion) {
        const text = read(fileName);
        if (text === undefined) return undefined;
        if (!fileName.startsWith(LIB)) return ts.createSourceFile(fileName, text, languageVersion, true);
        let cached = libCache.get(fileName);
        if (!cached || cached.text !== text) {
          cached = ts.createSourceFile(fileName, text, languageVersion, true);
          libCache.set(fileName, cached);
        }
        return cached;
      },
      getDefaultLibFileName: () => `${LIB}lib.d.ts`,
      getDefaultLibLocation: () => LIB.slice(0, -1),
      writeFile: () => {},
      getCurrentDirectory: () => "/",
      getCanonicalFileName: (f) => f,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => "\n",
      fileExists: (f) => read(f) !== undefined,
      readFile: read,
      resolveModuleNameLiterals(literals, containingFile) {
        return literals.map((literal) => {
          const name = literal.text;
          const own = name.startsWith(SRC) ? (sources.has(`${name}.tsx`) ? `${name}.tsx` : `${name}.ts`) : ownModule(name);
          if (own !== undefined) {
            if (read(own) === undefined) return { resolvedModule: undefined };
            const extension = own.endsWith(".d.ts") ? ts.Extension.Dts : own.endsWith(".tsx") ? ts.Extension.Tsx : ts.Extension.Ts;
            return { resolvedModule: { resolvedFileName: own, extension, isExternalLibraryImport: false } };
          }
          return { resolvedModule: untyped.has(name) ? undefined : resolve(name, containingFile, read) };
        });
      },
    };
    const roots = [HELPERS_FILE, ...declared, ...sources.keys()];
    if (files.has(UNTYPED_FILE)) roots.push(UNTYPED_FILE);
    return ts.createProgram({ rootNames: roots, options, host, oldProgram: old });
  }

  return {
    declarations: declared,
    runtimeFile,
    content,
    createProgram,
    componentFile() {
      const reactModule = `${runtimeModule}/react`;
      const index = ownModule(reactModule) ?? resolve(reactModule, `${SRC}__probe.ts`, content)?.resolvedFileName;
      return index?.replace(/index(\.d)?\.ts$/, "Component$1.ts");
    },
    hasTypes(module) {
      if (ownModule(module)) return true;
      const ambient = new RegExp(`declare\\s+module\\s+["']${module.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`);
      if (declared.some((path) => ambient.test(files.get(path)!))) return true;
      const found = resolve(module, `${SRC}__probe.ts`, content);
      return !!found && /\.(d\.[cm]?ts|tsx?|[cm]ts)$/.test(found.resolvedFileName);
    },
    declareUntyped(module, names) {
      const known = untyped.get(module) ?? new Set<string>(["default"]);
      untyped.set(module, known);
      names.forEach((n) => known.add(n));
      files.set(UNTYPED_FILE, [...untyped].map(([m, all]) => untypedModule(m, all)).join(""));
    },
  };
}

function untypedModule(module: string, names: Set<string>): string {
  const body = [...names].map((name) => {
    if (name === "default") return "const __default: any; export default __default;";
    return `export const ${name}: any; export type ${name}<A = any, B = any, C = any> = any;`;
  });
  return `declare module ${JSON.stringify(module)} {\n${body.join("\n")}\n}\n`;
}

/** Nomes exportados pelas declarações do runtime → se existem como valor. */
export function runtimeExports(env: Environment, runtimeModule: string): Map<string, boolean> {
  const out = new Map<string, boolean>();
  const add = (name: string, value: boolean): void => void out.set(name, value || out.get(name) === true);
  const seen = new Set<string>();
  const file = (path: string): void => {
    const content = env.content(path);
    if (content === undefined || seen.has(path)) return;
    seen.add(path);
    visit(ts.createSourceFile(path, content, ts.ScriptTarget.ES2022, false).statements, path);
  };
  const visit = (statements: ts.NodeArray<ts.Statement>, path: string): void => {
    for (const s of statements) {
      if (ts.isModuleDeclaration(s) && ts.isStringLiteral(s.name)) {
        if (s.name.text === runtimeModule && s.body && ts.isModuleBlock(s.body)) visit(s.body.statements, path);
      } else if (ts.isClassDeclaration(s) || ts.isFunctionDeclaration(s) || ts.isEnumDeclaration(s)) {
        if (s.name) add(s.name.text, true);
      } else if (ts.isVariableStatement(s)) {
        for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name)) add(d.name.text, true);
      } else if (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) {
        add(s.name.text, false);
      } else if (ts.isExportDeclaration(s) && s.exportClause && ts.isNamedExports(s.exportClause)) {
        for (const e of s.exportClause.elements) {
          if (!out.has(e.name.text)) add(e.name.text, !(s.isTypeOnly || e.isTypeOnly));
        }
      } else if (ts.isExportDeclaration(s) && !s.exportClause && s.moduleSpecifier && env.runtimeFile) {
        // `export * from "./scene3d/index"` do barril
        const target = new URL((s.moduleSpecifier as ts.StringLiteral).text, `file://${path}`).pathname;
        file(env.content(`${target}.d.ts`) !== undefined ? `${target}.d.ts` : `${target}/index.d.ts`);
      }
    }
  };
  // com o runtime em vários arquivos, classes internas não são exportações do módulo
  for (const path of env.runtimeFile ? [env.runtimeFile] : env.declarations) file(path);
  return out;
}
