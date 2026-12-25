/// <reference types="node" />
/** `compileProject` alimentado pelo sistema de arquivos (Node): usado pelo `stsc` e pelo plugin Vite. */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { compileProject, type CompileOptions, type CompileResult, type Diagnostic } from "../compiler";
import { SOURCE_EXT, stripExtension } from "../compiler/extension";

export { SOURCE_EXT, stripExtension };

export interface StsConfig {
  packages?: CompileOptions["packages"];
  globals?: Record<string, string>;
  frameRate?: number;
  sources?: string[];
}

export interface FsCompileOptions {
  /** raiz das fontes; padrão: deduzida do `package` do arquivo de entrada */
  root?: string;
  format?: "esm" | "iife";
  typeCheck?: boolean;
  declarations?: boolean;
  packages?: CompileOptions["packages"];
  globals?: Record<string, string>;
  /** padrão: `dist/stagescript-types.json`, gerado por `npm run build` */
  typeFiles?: Record<string, string>;
}

export interface FsCompileResult extends CompileResult {
  root: string;
  config: StsConfig;
  /** `diagnostics[i].file` e `files` são caminhos absolutos */
  files: string[];
}

const read = (path: string): string | undefined => {
  try {
    return statSync(path).isFile() ? readFileSync(path, "utf8") : undefined;
  } catch {
    return undefined;
  }
};

/**
 * `read` abaixo de `root` com o nome exato: no macOS e no Windows o sistema de arquivos aceitaria
 * `enemy.sts` para `Enemy.sts`, e uma variável `enemy` viraria uma classe.
 */
function exactCaseReader(root: string): (path: string) => string | undefined {
  const listings = new Map<string, Set<string>>();
  const list = (dir: string): Set<string> => {
    let names = listings.get(dir);
    if (!names) {
      let found: string[] = [];
      try {
        found = readdirSync(dir);
      } catch {
        /* a pasta não existe */
      }
      listings.set(dir, (names = new Set(found.map((n) => n.normalize("NFC")))));
    }
    return names;
  };
  return (path) => {
    let at = root;
    for (const part of path.split("/")) {
      if (part !== "." && part !== ".." && !list(at).has(part.normalize("NFC"))) return undefined;
      at = join(at, part);
    }
    return read(at);
  };
}

let defaultTypes: Record<string, string> | undefined;
function loadTypeFiles(): Record<string, string> {
  // este módulo fica dois níveis abaixo da raiz do pacote, tanto em src/ quanto em dist/
  const path = join(dirname(fileURLToPath(import.meta.url)), "../../dist/stagescript-types.json");
  const text = read(path);
  if (text === undefined) throw new Error(`Tipos do runtime não encontrados (${path}). Rode "npm run build".`);
  return (defaultTypes ??= JSON.parse(text) as Record<string, string>);
}

/** A raiz é a pasta do arquivo de entrada menos o caminho do seu `package`. */
export function findRoot(entry: string): string {
  const source = (read(entry) ?? "").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  const name = /^\s*package[ \t]+([\w$.]+)/m.exec(source)?.[1];
  const directory = dirname(resolve(entry));
  if (!name) return directory;
  const suffix = sep + name.split(".").join(sep);
  return directory.endsWith(suffix) ? directory.slice(0, -suffix.length) || sep : directory;
}

/** `sts.config.json` na raiz das fontes ou acima dela, até a pasta do `package.json`. */
function findConfig(root: string): string | undefined {
  for (let dir = root; ; dir = dirname(dir)) {
    const path = join(dir, "sts.config.json");
    if (existsSync(path)) return path;
    if (existsSync(join(dir, "package.json")) || dirname(dir) === dir) return undefined;
  }
}

/** Serve `node_modules/**` ao TypeScript, subindo a partir da raiz das fontes. */
function nodeModulesReader(root: string): (path: string) => string | undefined {
  return (path) => {
    const at = path.indexOf("node_modules/");
    if (at < 0) return undefined;
    const wanted = path.slice(at);
    for (let dir = root; ; dir = dirname(dir)) {
      const text = read(join(dir, wanted));
      if (text !== undefined || dirname(dir) === dir) return text;
    }
  };
}

export function compileFromFs(entry: string, options: FsCompileOptions = {}): FsCompileResult {
  const file = resolve(entry);
  const root = options.root ? resolve(options.root) : findRoot(file);
  const configPath = findConfig(root);
  let config: StsConfig = {};
  if (configPath) {
    try {
      config = JSON.parse(readFileSync(configPath, "utf8")) as StsConfig;
    } catch (error) {
      const message = `sts.config.json inválido: ${(error as Error).message}`;
      return {
        code: "",
        diagnostics: [{ file: configPath, line: 1, column: 1, message, severity: "error" }],
        files: [],
        root,
        config,
      };
    }
  }
  const result = compileProject({
    entry: relative(root, file).split(sep).join("/"),
    readFile: exactCaseReader(root),
    typeFiles: options.typeFiles ?? loadTypeFiles(),
    resolveTypeFile: nodeModulesReader(root),
    format: options.format ?? "esm",
    typeCheck: options.typeCheck,
    declarations: options.declarations,
    packages: { ...config.packages, ...options.packages },
    globals: { ...config.globals, ...options.globals },
    frameRate: config.frameRate,
    sources: config.sources,
  });
  let map = result.map;
  if (map) {
    const parsed = JSON.parse(map) as { sources: string[] };
    parsed.sources = parsed.sources.map((source) => join(root, source));
    map = JSON.stringify(parsed);
  }
  return {
    ...result,
    ...(map && { map }),
    diagnostics: result.diagnostics.map((d) => ({ ...d, file: resolve(root, d.file) })),
    files: result.files.map((f) => join(root, f)),
    root,
    config,
  };
}

/** `arquivo:linha:coluna - erro: mensagem`, com o caminho relativo a `cwd`. */
export function formatDiagnostic(d: Diagnostic, cwd: string = process.cwd()): string {
  const path = relative(cwd, d.file) || d.file;
  return `${path}:${d.line}:${d.column} - ${d.severity === "error" ? "erro" : "aviso"}: ${d.message}`;
}
