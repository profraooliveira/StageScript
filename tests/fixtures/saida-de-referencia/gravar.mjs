/**
 * Esta pasta guarda o JavaScript e o `.d.ts` que o compilador gera para as demos: o teste
 * `s-imports.test.ts` compara byte a byte e acusa qualquer mudança na saída.
 * Para regravar: `npm run build` e depois
 * `node tests/fixtures/saida-de-referencia/gravar.mjs`. Só faz sentido quando a saída muda de propósito.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compileFromFs } from "../../../dist/node/compileFromFs.js";

const here = import.meta.dirname;
const root = join(here, "../../..");
for (const [name, item] of Object.entries(JSON.parse(readFileSync(join(here, "entradas.json"), "utf8")))) {
  const { entry, packages } = typeof item === "string" ? { entry: item } : item;
  const result = compileFromFs(join(root, entry), { format: "esm", declarations: true, packages });
  const errors = result.diagnostics.filter((d) => d.severity === "error");
  if (errors.length) throw new Error(`${entry}: ${JSON.stringify(errors)}`);
  writeFileSync(join(here, `${name}.js.txt`), result.code);
  writeFileSync(join(here, `${name}.dts.txt`), result.dts);
  console.log(name, result.code.length, result.dts.length);
}
