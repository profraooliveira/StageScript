/** Um único `npm run build`, antes de todos os arquivos de teste, e só se `dist/` estiver desatualizado. */
// @ts-ignore
import { execFileSync } from "node:child_process";
// @ts-ignore
import { readdirSync, statSync } from "node:fs";
// @ts-ignore
import { join } from "node:path";

const repo: string = join(import.meta.dirname, "..");
// o primeiro e o último artefato que o build grava
const OUTPUTS = ["dist/stagescript.js", "dist/stagescript.react.js", "dist/stagescript.signalr.js", "dist/stagescript.browser.js", "dist/stagescript.compiler.js", "dist/node/compileFromFs.js", "dist/stagescript-types.json"];
const INPUTS = ["src", "scripts/gen-types.mjs", "package.json", "tsconfig.json", "vite.config.ts", "vite.react.config.ts", "vite.signalr.config.ts", "vite.browser.config.ts", "vite.node.config.ts"];

function modified(path: string): number[] {
  const stat = statSync(path);
  if (!stat.isDirectory()) return [stat.mtimeMs];
  return (readdirSync(path) as string[]).flatMap((name) => modified(join(path, name)));
}

function stale(): boolean {
  try {
    const built = Math.min(...OUTPUTS.map((p) => statSync(join(repo, p)).mtimeMs));
    return INPUTS.some((p) => modified(join(repo, p)).some((time) => time > built));
  } catch {
    return true;
  }
}

export default function setup(): void {
  if (stale()) execFileSync("npm", ["run", "build"], { cwd: repo, stdio: "pipe" });
}
