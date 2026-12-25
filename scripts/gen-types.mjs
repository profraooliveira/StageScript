/**
 * Gera as declarações do runtime e o "pacote de tipos" que o compilador recebe em `typeFiles`:
 * `dist/types/**` (para quem usa a biblioteca em TS) e `dist/stagescript-types.json`
 * (mapa caminho → conteúdo, legível em Node e no navegador).
 */
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src");

/** Emite (em memória) os `.d.ts` alcançados pelas entradas; chaves relativas a `src/`. */
function emitDeclarations(entries, types = []) {
  const program = ts.createProgram(entries.map((e) => join(src, e)), {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    types,
    paths: { stagescript: [join(src, "index.ts")] },
    strict: true,
    skipLibCheck: true,
    declaration: true,
    emitDeclarationOnly: true,
    rootDir: src,
    outDir: join(root, "dist/types"),
  });
  const out = {};
  const result = program.emit(undefined, (file, text) => {
    out[relative(join(root, "dist/types"), file).replaceAll("\\", "/")] = text;
  });
  const errors = [...ts.getPreEmitDiagnostics(program), ...result.diagnostics];
  if (errors.length) {
    throw new Error(errors.map((d) => `${d.file?.fileName ?? ""}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`).join("\n"));
  }
  return out;
}

/** `lib.es2022` e `lib.dom` mais tudo o que elas referenciam. */
function libFiles() {
  const libDir = dirname(fileURLToPath(import.meta.resolve("typescript")));
  const out = {};
  const add = (name) => {
    const file = `lib.${name}.d.ts`;
    if (file in out) return;
    out[file] = readFileSync(join(libDir, file), "utf8");
    for (const [, lib] of out[file].matchAll(/^\/\/\/\s*<reference\s+lib="([^"]+)"/gm)) add(lib);
  };
  ["es2022", "dom", "dom.iterable"].forEach(add);
  return out;
}

/** O `typeFiles` de `compileProject`, gerado a partir do código atual. */
export function generateTypeFiles() {
  const out = libFiles();
  for (const [path, text] of Object.entries(emitDeclarations(["index.ts", "react/index.ts", "signalr/index.ts"]))) out[`stagescript/${path}`] = text;
  return out;
}

function write(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

export function build() {
  const typeFiles = generateTypeFiles();
  write(join(root, "dist/stagescript-types.json"), JSON.stringify(typeFiles));
  const declarations = {
    ...emitDeclarations(["compiler/index.ts", "tooling/compileFromFs.ts", "vite-plugin.ts"], ["node"]),
    ...emitDeclarations(["index.ts", "react/index.ts", "signalr/index.ts"]),
  };
  for (const [path, text] of Object.entries(declarations)) write(join(root, "dist/types", path), text);
  copyFileSync(join(src, "sts-modules.d.ts"), join(root, "dist/types/sts-modules.d.ts"));
  return typeFiles;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = build();
  console.log(`tipos: dist/types/ e dist/stagescript-types.json (${Object.keys(files).length} arquivos)`);
}
