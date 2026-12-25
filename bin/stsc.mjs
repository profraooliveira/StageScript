#!/usr/bin/env node
// O compilador é escrito em TypeScript: o `stsc` roda a versão empacotada em dist/node/ por `npm run build`
// (o pacote `typescript` fica externo e os tipos do runtime vêm de dist/stagescript-types.json).
import { existsSync, mkdirSync, watch, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";

const USAGE = "uso: stsc Main.sts [-o main.js] [--format esm|iife] [--no-typecheck] [--declarations] [--sts-types] [--sourcemap] [--watch]";

function fail(message, code = 2) {
  console.error(message);
  process.exit(code);
}

let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: "string", short: "o" },
      format: { type: "string", default: "esm" },
      "no-typecheck": { type: "boolean" },
      declarations: { type: "boolean" },
      "sts-types": { type: "boolean" },
      sourcemap: { type: "boolean" },
      watch: { type: "boolean", short: "w" },
      help: { type: "boolean", short: "h" },
    },
  });
} catch (error) {
  fail(`${error.message}\n${USAGE}`);
}
const { values, positionals } = args;
if (values.help) {
  console.log(USAGE);
  process.exit(0);
}
const [entry, ...extra] = positionals;
if (!entry || extra.length) fail(USAGE);
if (values.format !== "esm" && values.format !== "iife") fail(`formato inválido: ${values.format}\n${USAGE}`);
if (values.declarations && !values.output) fail(`--declarations precisa de -o\n${USAGE}`);
if (values.sourcemap && !values.output) fail(`--sourcemap precisa de -o\n${USAGE}`);

const tool = new URL("../dist/node/compileFromFs.js", import.meta.url);
if (!existsSync(tool)) fail('stsc: dist/ não encontrado. Rode "npm run build" no pacote stagescript.', 1);
const { compileFromFs, formatDiagnostic, findRoot, SOURCE_EXT, stripExtension } = await import(tool.href);

function compile() {
  const result = compileFromFs(entry, {
    format: values.format,
    typeCheck: !values["no-typecheck"],
    declarations: values.declarations || values["sts-types"],
  });
  for (const d of result.diagnostics) console.error(formatDiagnostic(d));
  if (result.diagnostics.some((d) => d.severity === "error")) return false;
  // em iife, a document class fica numa variável global com o nome dela
  let code = values.format === "iife" ? `var ${basename(entry, SOURCE_EXT)} = ${result.code}` : result.code;
  // `Classe.d.sts.ts` ao lado do fonte: o TypeScript passa a tipar `import Classe from "./Classe.sts"`
  if (values["sts-types"]) writeFileSync(stripExtension(entry) + `.d${SOURCE_EXT}.ts`, result.dts);
  if (!values.output) {
    if (!values["sts-types"]) process.stdout.write(code);
    return true;
  }
  const output = resolve(values.output);
  mkdirSync(dirname(output), { recursive: true });
  if (values.sourcemap) {
    // as fontes passam a ser relativas à pasta da saída
    const map = JSON.parse(result.map);
    map.sources = map.sources.map((source) => relative(dirname(output), source).split(sep).join("/"));
    writeFileSync(`${output}.map`, JSON.stringify(map));
    code += `//# sourceMappingURL=${basename(output)}.map\n`;
  }
  writeFileSync(output, code);
  if (values.declarations) writeFileSync(output.replace(/\.[cm]?js$/, "") + ".d.ts", result.dts);
  return true;
}

function attempt() {
  try {
    return compile();
  } catch (error) {
    console.error(`stsc: ${error.message}`);
    return false;
  }
}

const ok = attempt();
if (values.watch) {
  let timer;
  watch(findRoot(entry), { recursive: true }, (_event, file) => {
    if (!file || !(file.endsWith(SOURCE_EXT) || file.endsWith("sts.config.json")) || file.includes("node_modules")) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (attempt()) console.error("stsc: recompilado");
    }, 100);
  });
  console.error("stsc: observando alterações (Ctrl+C para sair)");
} else {
  process.exitCode = ok ? 0 : 1;
}
