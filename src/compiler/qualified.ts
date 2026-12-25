/**
 * Nomes qualificados usados no meio do código (`new stagescript.display.Sprite()`, `var x:a.b.C`):
 * viram um nome local importado. É uma passada de texto antes da tradução.
 */
import { stagescriptEquivalent, isReusablePackage, isRuntimeName, missingPackageMessage, type TranslateError } from "./translate";
import ts from "typescript";
import { SOURCE_EXT } from "./extension";
import { Rewriter, type Rewritten } from "./rewriter";
import type { Scanned } from "./translate";

export interface Reference {
  /** nome com que o código passa a se referir à classe */
  local: string;
  /** nome simples exportado */
  name: string;
  /** arquivo `.sts`; ausente para o runtime */
  file?: string;
}

export interface QualifyOptions {
  exists: (file: string) => boolean;
  runtime: Map<string, boolean>;
}

export function qualifyNames(source: string, { tokens }: Scanned, { exists, runtime }: QualifyOptions) {
  const rw = new Rewriter(source);
  const references = new Map<string, Reference>();
  /** nomes qualificados de pacotes que não existem no StageScript */
  const errors: TranslateError[] = [];
  const isName = (i: number): boolean => {
    const t = tokens[i];
    return !!t && (t.kind === ts.SyntaxKind.Identifier || (t.kind >= ts.SyntaxKind.FirstKeyword && t.kind <= ts.SyntaxKind.LastKeyword));
  };

  for (let i = 0; i < tokens.length; i++) {
    if (!isName(i) || tokens[i - 1]?.text === ".") continue;
    const parts = [tokens[i]!.text];
    let j = i;
    while (tokens[j + 1]?.text === "." && isName(j + 2)) {
      j += 2;
      parts.push(tokens[j]!.text);
    }
    // as declarações `import a.b.C` e `package a.b` ficam como estão
    const previous = tokens[i - 1]?.text;
    if (parts.length < 2 || previous === "import" || previous === "package") continue;
    for (let n = parts.length; n >= 2; n--) {
      const name = parts[n - 1]!;
      const packageName = parts.slice(0, n - 1);
      const builtin = isRuntimeName(`${packageName.join(".")}.`);
      const file = `${parts.slice(0, n).join("/")}${SOURCE_EXT}`;
      if (!builtin && !(/^[A-Z]/.test(name) && exists(file))) {
        const qualified = parts.slice(0, n).join(".");
        const replacement = stagescriptEquivalent(qualified);
        if (!replacement || !runtime.has(name) || !looksLikePackage(packageName, name)) continue;
        errors.push({ pos: tokens[i]!.start, message: missingPackageMessage(qualified, replacement) });
        break;
      }
      if (builtin && !runtime.has(name)) continue;
      // o próprio nome simples quando o `import` desse mesmo nome qualificado já o reserva
      const local = hasImport(tokens, parts.slice(0, n)) ? name : `${name}$q$${packageName.join("$")}`;
      references.set(local, { local, name, ...(builtin ? {} : { file }) });
      rw.replace(tokens[i]!.start, tokens[i + 2 * (n - 1)]!.end, local);
      break;
    }
    i = j;
  }
  const pass: Rewritten | undefined = references.size ? rw.apply() : undefined;
  return { pass, references: [...references.values()], errors };
}

/** Evita confundir um acesso a membro de uma variável chamada `flash` ou `html` com um nome de pacote. */
function looksLikePackage(packageName: string[], name: string): boolean {
  const pkg = packageName.join(".");
  if (isReusablePackage(`${pkg}.`)) return packageName.length === 1 && (pkg === "scene3d" ? /^[A-Z]/.test(name) : name.startsWith("Html"));
  return packageName.length >= 2;
}

/** É o primeiro `import` com esse nome simples? */
function hasImport(tokens: Scanned["tokens"], parts: string[]): boolean {
  const name = parts[parts.length - 1];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i]!.text !== "import" || tokens[i - 1]?.text === ".") continue;
    const found = [tokens[i + 1]?.text];
    let j = i + 1;
    while (tokens[j + 1]?.text === ".") {
      j += 2;
      found.push(tokens[j]?.text);
    }
    if (found[found.length - 1] === name) return found.join(".") === parts.join(".");
  }
  return false;
}
