/**
 * O `typeFiles` do compilador, lido de `dist/stagescript-types.json` (o `global-setup` garante que está em dia).
 * Gerar de novo em cada arquivo de teste custa um programa TypeScript inteiro do runtime por arquivo.
 */
// @ts-ignore -- node só nos testes
import { readFileSync } from "node:fs";
// @ts-ignore
import { join } from "node:path";

export const typeFiles: Record<string, string> = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "dist/stagescript-types.json"), "utf8"),
);
