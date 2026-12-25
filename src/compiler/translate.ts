/**
 * `.sts` (sintaxe AS3) → TypeScript por reescrita de tokens (`ts.createScanner`).
 * Não há parser próprio: só as construções que diferem do TS são reescritas, sempre
 * preservando as linhas; o TypeScript faz o resto. Sintaxe de expressão do TS/JS
 * (async/await, arrows, template strings, genéricos) passa intacta.
 */
import ts from "typescript";
import { Rewriter } from "./rewriter";

export interface Token {
  kind: ts.SyntaxKind;
  text: string;
  start: number;
  end: number;
  newline: boolean;
}

/** Pacotes que o próprio runtime implementa: `stagescript.*`, espelhando as pastas de `src/`. */
export const isRuntimeName = (qualified: string): boolean => qualified.startsWith("stagescript.");

/** Prefixos sem pacote no StageScript → o pacote a sugerir. */
const PACKAGE_HINTS: [RegExp, string][] = [
  [/^com\.adobe\.utils\./, "stagescript.utils3D."],
  [/^(flash|com\.adobe)\./, "stagescript."],
  [/^(html|scene3d)\./, "stagescript.$1."],
];

/** Nome `stagescript.*` a sugerir para um nome sem o prefixo do runtime, ou undefined se não houver. */
export function stagescriptEquivalent(qualified: string): string | undefined {
  const rule = PACKAGE_HINTS.find(([pattern]) => pattern.test(qualified));
  return rule && qualified.replace(rule[0], rule[1]);
}

/** `html` e `scene3d` são nomes que o usuário pode dar às próprias pastas; os outros nunca resolvem. */
export const isReusablePackage = (qualified: string): boolean => /^(html|scene3d)\./.test(qualified);

export const missingPackageMessage = (qualified: string, replacement: string): string =>
  `O pacote de "${qualified}" não existe no StageScript: use \`import ${replacement};\`.`;

/** `import a.b.C;` */
export interface ScannedImport {
  name: string; // nome qualificado, ex.: "stagescript.display.Sprite" ou "game.*"
  start: number;
  end: number;
}

/** `import { X } from "modulo";` — fica como está no TypeScript. */
export interface EsImport {
  module: string;
  /** posição do literal com o nome do módulo */
  moduleStart: number;
  moduleEnd: number;
  /** nomes locais criados pelo import */
  locals: string[];
  start: number;
  end: number;
}

export interface Scanned {
  source: string;
  tokens: Token[];
  /** índice do par de cada bracket */
  match: Map<number, number>;
  imports: ScannedImport[];
  esImports: EsImport[];
  /** identificadores que não aparecem depois de `.` */
  identifiers: Set<string>;
  /** classes/interfaces declaradas no arquivo */
  declared: Set<string>;
  /** há marcação (literal XML, lida como JSX) */
  hasJsx: boolean;
}

const K = ts.SyntaxKind;

function endsExpression(t: Token | undefined): boolean {
  if (!t) return false;
  if (t.kind === K.Identifier || t.kind === K.NumericLiteral || t.kind === K.StringLiteral) return true;
  if (t.kind === K.RegularExpressionLiteral || t.kind === K.JsxClosingElement) return true;
  if (t.kind === K.NoSubstitutionTemplateLiteral || t.kind === K.TemplateTail) return true;
  if (t.text === ")" || t.text === "]" || t.text === "}") return true;
  if (["this", "super", "true", "false", "null"].includes(t.text)) return true;
  // palavras-chave contextuais usadas como nome (ex.: `type`, `get`)
  return t.kind > K.LastReservedWord && t.kind <= K.LastKeyword && t.text !== "await";
}

/** Depois destes tokens, um `<` colado num nome é marcação e não "menor que". */
const BEFORE_MARKUP = new Set(["(", "[", "{", ",", "=", ":", "?", "&&", "||", "??", "=>", "!", "return", "yield", "case", "+=", "||=", "&&=", "??="]);

/**
 * `<` em `end` abre um elemento? `Vector.<T>`, `new <T>[...]`, genéricos (`<T>(x) => x`) e
 * comparações ficam de fora.
 */
function opensMarkup(source: string, end: number, previous: Token | undefined): boolean {
  if (previous && !BEFORE_MARKUP.has(previous.text)) return false;
  const rest = source.slice(end);
  if (rest.startsWith(">")) return rest.includes("</>");
  const name = /^[A-Za-z_$][\w$.:-]*/.exec(rest)?.[0];
  if (!name) return false;
  return rest.includes(`</${name}`) || (rest.includes("/>") && !/^[\w$]+\s*(,|extends\s|>\s*\()/.test(rest));
}

export function scan(source: string): Scanned {
  const scanner = ts.createScanner(ts.ScriptTarget.ES2022, true, ts.LanguageVariant.Standard, source);
  const tokens: Token[] = [];
  /** pilha de chaves; `true` = `${` de template string */
  const braces: boolean[] = [];
  let hasJsx = false;

  const push = (kind: ts.SyntaxKind, text: string, start: number, end: number, newline: boolean): void =>
    void tokens.push({ kind, text, start, end, newline });
  const current = (kind: ts.SyntaxKind): void =>
    push(kind, scanner.getTokenText(), scanner.getTokenStart(), scanner.getTokenEnd(), scanner.hasPrecedingLineBreak());

  /** Um token de código (que pode ser o começo de um elemento de marcação). */
  function code(kind: ts.SyntaxKind): void {
    if (kind === K.LessThanToken && opensMarkup(source, scanner.getTokenEnd(), tokens[tokens.length - 1])) return markup();
    if ((kind === K.SlashToken || kind === K.SlashEqualsToken) && !endsExpression(tokens[tokens.length - 1])) {
      kind = scanner.reScanSlashToken();
    }
    if (kind === K.TemplateHead) braces.push(true);
    else if (kind === K.OpenBraceToken) braces.push(false);
    else if (kind === K.CloseBraceToken) {
      if (braces[braces.length - 1]) {
        kind = scanner.reScanTemplateToken(false);
        if (kind !== K.TemplateMiddle) braces.pop();
      } else braces.pop();
    }
    current(kind);
  }

  /*
   * Marcação: só as chaves `{...}` viram tokens (é código AS3), mais os nomes de componentes (para
   * o import automático). O resto fica de fora da lista, portanto o tradutor não o toca; quem lê
   * e valida o JSX é o TypeScript.
   */
  function markup(): void {
    hasJsx = true;
    const start = scanner.getTokenStart();
    push(K.Unknown, "<jsx", start, start + 1, scanner.hasPrecedingLineBreak());
    scanner.setLanguageVariant(ts.LanguageVariant.JSX);
    element();
    scanner.setLanguageVariant(ts.LanguageVariant.Standard);
    const end = scanner.getTokenEnd();
    push(K.JsxClosingElement, "jsx>", end - 1, end, false);
  }

  /** `{ código }` dentro da marcação; o `{` acabou de ser lido. */
  function expression(): void {
    scanner.setLanguageVariant(ts.LanguageVariant.Standard);
    const depth = braces.length;
    code(K.OpenBraceToken);
    while (braces.length > depth) {
      const kind = scanner.scan();
      if (kind === K.EndOfFileToken) break;
      code(kind);
    }
    scanner.setLanguageVariant(ts.LanguageVariant.JSX);
  }

  /** Um elemento, a partir de logo depois do `<`; termina no `>` que o fecha. */
  function element(): void {
    let kind = scanner.scan();
    if (kind !== K.GreaterThanToken) {
      scanner.scanJsxIdentifier();
      const name = scanner.getTokenValue();
      const nameStart = scanner.getTokenStart();
      const nameEnd = scanner.getTokenEnd();
      if (/^[A-Z_$]/.test(name) || source[nameEnd] === ".") push(K.Identifier, name, nameStart, nameEnd, false);
      kind = scanner.scan();
      while (kind === K.DotToken || kind === K.ColonToken) {
        scanner.scan();
        scanner.scanJsxIdentifier();
        kind = scanner.scan();
      }
      // atributos
      while (kind !== K.GreaterThanToken) {
        if (kind === K.EndOfFileToken) return;
        if (kind === K.SlashToken) {
          scanner.scan(); // o `>` de `/>`
          return;
        }
        if (kind === K.OpenBraceToken) {
          expression();
          kind = scanner.scan();
          continue;
        }
        scanner.scanJsxIdentifier();
        kind = scanner.scan();
        if (kind !== K.EqualsToken) continue;
        kind = scanner.scanJsxAttributeValue();
        if (kind === K.OpenBraceToken) expression();
        else if (kind === K.LessThanToken) element();
        kind = scanner.scan();
      }
    }
    // filhos
    for (;;) {
      kind = scanner.scanJsxToken();
      if (kind === K.EndOfFileToken) return;
      if (kind === K.OpenBraceToken) expression();
      else if (kind === K.LessThanToken) element();
      else if (kind === K.LessThanSlashToken) {
        do kind = scanner.scan();
        while (kind !== K.GreaterThanToken && kind !== K.EndOfFileToken);
        return;
      }
    }
  }

  for (;;) {
    const kind = scanner.scan();
    if (kind === K.EndOfFileToken) break;
    code(kind);
  }

  const match = new Map<number, number>();
  const stack: number[] = [];
  const identifiers = new Set<string>();
  const declared = new Set<string>();
  const imports: ScannedImport[] = [];
  const esImports: EsImport[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    const prev = tokens[i - 1]?.text;
    if (t.text === "(" || t.text === "[" || t.text === "{") stack.push(i);
    else if (t.text === ")" || t.text === "]" || t.text === "}") {
      const open = stack.pop();
      if (open !== undefined) {
        match.set(open, i);
        match.set(i, open);
      }
    }
    if (isName(t) && prev !== ".") identifiers.add(t.text);
    if ((t.text === "class" || t.text === "interface") && prev !== "." && isName(tokens[i + 1])) {
      declared.add(tokens[i + 1]!.text);
    }
    if (t.text !== "import" || prev === ".") continue;
    const next = tokens[i + 1];
    if (!next) continue;
    const after = tokens[i + 2]?.text;
    const es =
      next.text === "{" ||
      next.text === "*" ||
      next.kind === K.StringLiteral ||
      (isName(next) && (after === "from" || after === ",")) ||
      (next.text === "type" && (after === "{" || after === "*" || isName(tokens[i + 2])));
    if (es) {
      let j = i + 1;
      while (j < tokens.length && tokens[j]!.kind !== K.StringLiteral) j++;
      const module = tokens[j];
      if (!module) continue;
      const locals: string[] = [];
      for (let k = i + 1; k < j; k++) {
        const name = tokens[k]!;
        if (isName(name) && !["from", "as", "type"].includes(name.text) && tokens[k + 1]!.text !== "as") locals.push(name.text);
      }
      if (tokens[j + 1]?.text === ";") j++;
      esImports.push({ module: module.text.slice(1, -1), moduleStart: module.start, moduleEnd: module.end, locals, start: t.start, end: tokens[j]!.end });
      i = j;
    } else if (isName(next)) {
      let j = i + 1;
      let name = next.text;
      while (tokens[j + 1]?.text === "." && tokens[j + 2]) {
        const part = tokens[j + 2]!.text;
        name += "." + (part === "*=" ? "*" : part);
        j += 2;
      }
      if (tokens[j + 1]?.text === ";") j++;
      imports.push({ name, start: t.start, end: tokens[j]!.end });
      i = j;
    }
  }
  return { source, tokens, match, imports, esImports, identifiers, declared, hasJsx };
}

function isName(t: Token | undefined): boolean {
  return !!t && (t.kind === K.Identifier || (t.kind >= K.FirstKeyword && t.kind <= K.LastKeyword));
}

export interface TranslateOptions {
  /** linha(s) de import a inserir no início (mesma linha, sem quebras) */
  prelude: string;
  /** texto que substitui cada `import a.b.C` do arquivo, na ordem de `Scanned.imports` */
  importText: string[];
  /** interfaces sem valor em runtime (não entram em `__implements`) */
  typeOnly: (name: string) => boolean;
  /** superclasse externa sem tipos: a subclasse aceita qualquer membro */
  untypedBase: (name: string) => boolean;
  /** novo nome de módulo para um `import ... from "..."` (undefined = fica como está) */
  moduleName?: (module: string) => string | undefined;
  /** arquivo sem `package`: o topo é corpo de função (ver `script.ts`) */
  script?: boolean;
}

export interface TranslateError {
  pos: number;
  message: string;
}

const MODIFIERS = new Set([
  "public",
  "private",
  "protected",
  "internal",
  "static",
  "override",
  "final",
  "dynamic",
  "native",
  "virtual",
  "async",
]);

const TYPE_MAP: Record<string, string> = {
  Number: "number",
  String: "string",
  Boolean: "boolean",
  Object: "__Object",
  Array: "any[]",
  Function: "__Fn",
  Class: "any",
};

interface TypeRef {
  /** texto TS do tipo */
  type: string;
  /** expressão de valor (para `is`/`as`) */
  value: string;
  /** primeiro índice depois do tipo */
  next: number;
}

function defaultFill(type: string): string {
  if (type === "int" || type === "uint" || type === "number") return "0";
  if (type === "boolean") return "false";
  return "null";
}

export function translate(scanned: Scanned, options: TranslateOptions) {
  const { source, tokens: T, match } = scanned;
  const rw = new Rewriter(source);
  const errors: TranslateError[] = [];
  const text = (i: number): string => T[i]?.text ?? "";
  const blank = (i: number, j = i): void => rw.replace(T[i]!.start, T[j]!.end, "");
  const set = (i: number, value: string, j = i): void => rw.replace(T[i]!.start, T[j]!.end, value);
  const close = (i: number): number => match.get(i) ?? T.length - 1;

  /** Lê um tipo (AS3 ou TS) a partir de `i`. */
  function parseType(i: number): TypeRef {
    const t = text(i);
    if (t === "*") return { type: "any", value: "Object", next: i + 1 };
    if (t === "*=") return { type: "any =", value: "Object", next: i + 1 };
    if (t === "Vector" && text(i + 1) === "." && text(i + 2) === "<") {
      const inner = parseType(i + 3);
      let next = inner.next;
      if (text(next) === ">") next++;
      const element = inner.type === "__Fn" ? "(__Fn)" : inner.type;
      return { type: `${element}[]`, value: "Array", next };
    }
    if (!isName(T[i])) return { type: "", value: "", next: i };
    let name = t;
    let j = i + 1;
    while (text(j) === "." && isName(T[j + 1])) {
      name += "." + text(j + 1);
      j += 2;
    }
    let type = scanned.declared.has(name) ? name : (TYPE_MAP[name] ?? name);
    if (text(j) === "<") {
      const args: string[] = [];
      do {
        const arg = parseType(j + 1);
        args.push(arg.type);
        j = arg.next;
      } while (text(j) === ",");
      if (text(j) === ">") j++;
      type = `${name === "Array" ? "Array" : type}<${args.join(", ")}>`;
    }
    while (text(j) === "[" && text(j + 1) === "]") {
      type += "[]";
      j += 2;
    }
    return { type, value: name, next: j };
  }

  /** Reescreve `: Tipo` em `i`; devolve o índice seguinte. `promise`: retorno de função `async`. */
  function annotation(i: number, promise = false): { next: number; type: string } {
    if (text(i) !== ":") return { next: i, type: "" };
    const ref = parseType(i + 1);
    const type = promise && ref.type && !/^Promise\b/.test(ref.type) ? `Promise<${ref.type}>` : ref.type;
    if (ref.next > i + 1) set(i + 1, type, ref.next - 1);
    return { next: ref.next, type };
  }

  /** `[Json(...)]` / `[Transient]` → comentário `@sts` com JSON, lido depois na AST. */
  function metadata(open: number, end: number): string {
    const tag = text(open + 1);
    const data: { name?: string; required?: boolean; transient?: boolean } = {};
    const fail = (i: number, message: string): void => void errors.push({ pos: T[i]!.start, message });
    if (tag === "Transient") {
      data.transient = true;
      if (end !== open + 2) fail(open + 1, "[Transient] não aceita argumentos.");
    } else if (text(open + 2) === "(") {
      const last = close(open + 2);
      for (let k = open + 3; k < last; k++) {
        const key = text(k);
        if (key === ",") continue;
        if (key === "name" && text(k + 1) === "=" && T[k + 2]?.kind === K.StringLiteral) {
          const literal = ts.createSourceFile("m.ts", `(${text(k + 2)})`, ts.ScriptTarget.ES2022).statements[0] as ts.ExpressionStatement;
          data.name = ((literal.expression as ts.ParenthesizedExpression).expression as ts.StringLiteral).text;
          k += 2;
        } else if (key === "required" && (text(k + 1) === "," || k + 1 === last)) {
          data.required = true;
        } else {
          fail(k, `[Json]: chave desconhecida ou mal escrita "${key}" (use name="..." e required).`);
          break;
        }
      }
    }
    // `*/` dentro de um nome não pode fechar o comentário
    return `/*@sts ${JSON.stringify(data).replace(/\*\//g, "*\\/")}*/`;
  }
  /** metadados que antecedem o token de índice da chave */
  const metadataBefore = new Map<number, string[]>();

  /** Índice de onde termina uma expressão iniciada em `i`, procurando `, nome` de uma lista de `var`. */
  function nextDeclarator(i: number): number {
    for (let j = i; j < T.length; j++) {
      const t = text(j);
      if (t === "(" || t === "[" || t === "{") {
        j = close(j);
        continue;
      }
      if (t === ";" || t === ")" || t === "]" || t === "}" || t === "in") return -1;
      if (["var", "const", "if", "for", "while", "return", "switch", "throw", "try"].includes(t)) return -1;
      if (t === ",") return j;
    }
    return -1;
  }

  /** Anota todos os declaradores de um `var`/`const`; devolve as vírgulas que os separam. */
  function declarators(nameIndex: number): number[] {
    const commas: number[] = [];
    let i = nameIndex;
    for (;;) {
      const { next } = annotation(i + 1);
      const comma = nextDeclarator(next);
      if (comma < 0 || !isName(T[comma + 1])) return commas;
      commas.push(comma);
      i = comma + 1;
    }
  }

  const annotated = new Set<number>();
  function params(open: number): void {
    if (annotated.has(open)) return;
    annotated.add(open);
    const end = close(open);
    for (let i = open + 1; i < end; i++) {
      const t = text(i);
      if (t === "(" || t === "[" || t === "{") {
        i = close(i);
        continue;
      }
      const prev = text(i - 1);
      if ((prev === "(" || prev === "," || prev === "...") && isName(T[i]) && text(i + 1) === ":") {
        i = annotation(i + 1).next - 1;
      }
    }
  }

  /** `(a:Number):String => ...` — anota os tipos AS3 também nas arrow functions. */
  function arrow(open: number): void {
    const async = text(open - 1) === "async";
    const after = close(open) + 1;
    if (text(after) === "=>") params(open);
    else if (text(after) === ":") {
      const ref = parseType(after + 1);
      if (text(ref.next) === "=>") {
        params(open);
        annotation(after, async);
      }
    }
  }

  /** `function` em qualquer contexto. `member` = dentro de classe/interface. */
  function func(
    i: number,
    member?: { className: string; hasSuper: boolean; kind: "class" | "interface" },
    async = text(i - 1) === "async",
  ): void {
    let j = i + 1;
    let accessor = false;
    const setter = text(j) === "set";
    if ((text(j) === "get" || text(j) === "set") && isName(T[j + 1])) {
      accessor = true;
      j++;
    }
    let name = "";
    if (isName(T[j])) name = text(j++);
    if (text(j) === "<") {
      while (j < T.length && text(j) !== "(") j++;
    }
    if (text(j) !== "(") return;
    params(j);
    const after = close(j) + 1;
    if (member) blank(i);
    const isCtor = !!member && member.kind === "class" && !accessor && name === member.className;
    if (isCtor) {
      set(j - 1, "constructor");
      let body = after;
      if (text(after) === ":") {
        const ref = parseType(after + 1);
        blank(after, ref.next - 1);
        body = ref.next;
      }
      if (member.hasSuper && text(body) === "{") {
        const end = close(body);
        let calls = false;
        for (let k = body + 1; k < end; k++) if (text(k) === "super" && text(k + 1) === "(") calls = true;
        if (!calls) rw.insert(T[body]!.end, " super();");
      }
    } else if (accessor && setter && text(after) === ":") {
      // o TS não aceita tipo de retorno em `set`
      blank(after, parseType(after + 1).next - 1);
    } else {
      annotation(after, async);
    }
  }

  type Frame = { kind: "top" | "package" | "class" | "interface" | "other"; name: string; hasSuper: boolean; after: string };
  const frames: Frame[] = [{ kind: options.script ? "other" : "top", name: "", hasSuper: false, after: "" }];
  /** `extends Tipo;` de um roteiro */
  let base: { name: string; pos: number } | undefined;
  /** o roteiro já passou dos `import` e do `extends` */
  let instructions = false;
  /** funções soltas marcadas com `override` */
  const overrides = new Set<string>();
  const pending = new Map<number, Frame>();
  const handled = new Set<number>();
  const importStarts = new Map(scanned.imports.map((im, n) => [im.start, n]));
  const esStarts = new Map(scanned.esImports.map((im) => [im.start, im]));

  function memberPosition(i: number): boolean {
    const p = T[i - 1];
    if (!p) return true;
    if (p.text === "{" || p.text === "}" || p.text === ";" || p.text === "]" || p.text === ")") return true;
    return T[i]!.newline && p.text !== "=" && p.text !== "," && p.text !== "." && p.text !== "+";
  }

  function declaration(i: number): void {
    const frame = frames[frames.length - 1]!;
    const mods: string[] = [];
    let j = i;
    while (MODIFIERS.has(text(j)) && text(j + 1) !== ":" && text(j + 1) !== "=" && text(j + 1) !== "(") {
      mods.push(text(j++));
    }
    const kw = text(j);
    const access = mods.find((m) => m === "public" || m === "private" || m === "protected") ?? "";
    const isStatic = mods.includes("static");
    const isAsync = mods.includes("async");
    const inClass = frame.kind === "class";

    if (kw === "class" || kw === "interface") {
      const name = text(j + 1);
      const exported = frame.kind === "package" ? "export " : "";
      if (j > i) set(i, exported + kw, j);
      else set(j, exported + kw);
      let k = j + 2;
      let hasSuper = false;
      let dynamic = mods.includes("dynamic");
      const parents: string[] = [];
      let clause = "";
      let angle = 0;
      while (k < T.length && text(k) !== "{") {
        if (text(k) === "<") angle++;
        else if (text(k) === ">") angle--;
        else if (angle > 0) {
          // argumentos de tipo genérico
        } else if (text(k) === "extends" || text(k) === "implements") {
          clause = text(k);
          if (clause === "extends" && kw === "class") {
            hasSuper = true;
            if (options.untypedBase(text(k + 1))) dynamic = true;
          }
        } else if (isName(T[k]) && text(k - 1) !== ".") {
          if (clause === "implements" || (kw === "interface" && clause === "extends")) {
            parents.push(parseType(k).value);
          }
        }
        k++;
      }
      const values = parents.filter((p) => !options.typeOnly(p));
      let after = "";
      if (kw === "interface") {
        after = ` ${exported}var ${name}: __Interface<${name}> = __interface("${name}", [${values.join(", ")}]);`;
      } else if (values.length) {
        after = ` __implements(${name}, [${values.join(", ")}]);`;
      }
      pending.set(k, { kind: kw, name, hasSuper, after });
      if (dynamic && text(k) === "{") rw.insert(T[k]!.end, " [key: string]: any;");
      for (let n = i; n <= j + 1; n++) handled.add(n);
      return;
    }

    const prefix: string[] = [];
    if (inClass) {
      if (access) prefix.push(access);
      if (isStatic) prefix.push("static");
      if (mods.includes("override")) prefix.push("override");
    } else if (frame.kind === "package" && (kw === "function" || kw === "var" || kw === "const")) {
      prefix.push("export");
    }
    if (isAsync && kw === "function") prefix.push("async");

    if (kw === "function") {
      if (j > i) rw.replace(T[i]!.start, T[j]!.start, prefix.length ? prefix.join(" ") + " " : "");
      else if (prefix.length) rw.insert(T[j]!.start, prefix.join(" ") + " ");
      const member =
        frame.kind === "class" || frame.kind === "interface"
          ? { className: frame.name, hasSuper: frame.hasSuper, kind: frame.kind }
          : undefined;
      func(j, member, isAsync);
      handled.add(j);
    } else if (kw === "var" || kw === "const") {
      if (inClass) {
        if (kw === "const") prefix.push("readonly");
        const head = prefix.join(" ");
        set(i, head, j);
        const meta = metadataBefore.get(i) ?? [];
        const commas = declarators(j + 1);
        if (commas.length && meta.some((m) => m.includes('"name":'))) {
          errors.push({ pos: T[i]!.start, message: "[Json(name)] não vale numa declaração com vários campos: declare um por linha." });
        }
        // os demais metadados valem para cada campo da declaração
        for (const comma of commas) set(comma, `; ${meta.join("")}${head}`.trimEnd() + " ");
      } else {
        if (j > i) rw.replace(T[i]!.start, T[j]!.start, prefix.join(" ") + " ");
        else if (prefix.length) rw.insert(T[j]!.start, prefix.join(" ") + " ");
        declarators(j + 1);
      }
      handled.add(j);
    } else if (j > i) {
      // método sem `function` (sintaxe TS) ou construção não reconhecida: mantém `async`
      rw.replace(T[i]!.start, T[j]!.start, isAsync ? "async " : "");
    }
    for (let n = i; n < j; n++) handled.add(n);
  }

  function forStatement(i: number): void {
    let open = i + 1;
    const each = text(open) === "each";
    if (each) {
      blank(open);
      open++;
    }
    if (text(open) !== "(") return;
    const end = close(open);
    let inAt = -1;
    for (let k = open + 1; k < end; k++) {
      const t = text(k);
      if (t === "(" || t === "[" || t === "{") k = close(k);
      else if (t === ";") return;
      else if (t === "in" && inAt < 0) inAt = k;
    }
    if (inAt < 0) return;
    let k = open + 1;
    const declares = text(k) === "var" || text(k) === "const" || text(k) === "let";
    if (declares) {
      handled.add(k);
      k++;
    }
    let type = "";
    if (declares && text(k + 1) === ":") {
      const ref = parseType(k + 2);
      type = ref.type;
      blank(k + 1, ref.next - 1);
    }
    let helper = "__values";
    if (!each) helper = type === "int" || type === "uint" || type === "number" ? "__numkeys" : "__keys";
    set(inAt, `of ${helper}${type ? `<${type}>` : ""}(`);
    rw.insert(T[end]!.start, ")");
  }

  function tryStatement(i: number): void {
    const block = i + 1;
    if (text(block) !== "{") return;
    const catches: { kw: number; name: number; type: TypeRef | null; body: number }[] = [];
    let k = close(block) + 1;
    while (text(k) === "catch" && text(k + 1) === "(") {
      const open = k + 1;
      const name = open + 1;
      const type = text(name + 1) === ":" ? parseType(name + 2) : null;
      const body = close(open) + 1;
      catches.push({ kw: k, name, type, body });
      handled.add(k);
      k = close(body) + 1;
    }
    if (!catches.length) return;
    const all = (c: (typeof catches)[number]): boolean => !c.type || c.type.value === "Error" || c.type.value === "Object";
    if (catches.length === 1 && all(catches[0]!)) {
      const c = catches[0]!;
      if (c.type) blank(c.name + 1, c.type.next - 1);
      return;
    }
    catches.forEach((c, n) => {
      const test = c.type && c.type.value !== "Object" ? `if (__e /*@is*/instanceof ${c.type.value}) ` : "";
      const head = n === 0 ? "catch (__e) { " : "else ";
      set(c.kw, `${head}${test}{ let ${text(c.name)}: any = __e;`, c.body);
    });
    const last = catches[catches.length - 1]!;
    const rethrow = last.type && last.type.value !== "Object" ? " else throw __e;" : "";
    rw.insert(T[close(last.body)]!.end, `${rethrow} }`);
  }

  const fail = (i: number, message: string): void => void errors.push({ pos: T[i]!.start, message });
  /** só em roteiro: o que o topo não aceita */
  function scriptToken(i: number): void {
    const t = text(i);
    const prev = text(i - 1);
    const next = T[i + 1];
    if ((t === "class" || t === "interface") && prev !== "." && isName(next) && !next!.newline) {
      fail(i, `Um roteiro não declara \`${t}\`: mova para um arquivo próprio ou envolva este em package { }.`);
      return;
    }
    if (frames.length > 1 || !(prev === "" || prev === "{" || prev === "}" || prev === ";" || T[i]!.newline)) return;
    let j = i;
    while (MODIFIERS.has(text(j))) j++;
    if (!["var", "const", "let", "function"].includes(text(j))) return;
    const named = text(j + 1) === "*" ? j + 2 : j + 1;
    if (text(named) === "constructor") return fail(named, '"constructor" é reservado: use outro nome.');
    const accessor = text(j) === "function" && (text(j + 1) === "get" || text(j + 1) === "set") && isName(T[j + 2]);
    const refused = T.slice(i, j).some((m) => m.text !== "async" && !(m.text === "override" && text(j) === "function"));
    if (refused || accessor) return fail(i, "Modificadores e get/set só valem em classe: envolva o arquivo em package { }.");
    // o TS só aceita `override` num método: sai daqui e `script.ts` o põe no método
    for (let k = i; k < j; k++) {
      if (text(k) !== "override") continue;
      blank(k);
      handled.add(k);
      overrides.add(text(j + 1) === "*" ? text(j + 2) : text(j + 1));
    }
  }

  for (let i = 0; i < T.length; i++) {
    const t = T[i]!;
    const prev = T[i - 1];
    const frame = frames[frames.length - 1]!;
    if (options.script) {
      scriptToken(i);
      if (frames.length === 1 && t.text !== ";" && !importStarts.has(t.start) && !esStarts.has(t.start)) {
        if (t.text === "extends" && !instructions && isName(T[i + 1])) {
          let j = i + 1;
          while (text(j + 1) === "." && isName(T[j + 2])) j += 2;
          if (base) fail(i, "Um roteiro tem um só `extends`.");
          base = { name: source.slice(T[i + 1]!.start, T[j]!.end), pos: T[i + 1]!.start };
          if (text(j + 1) === ";") j++;
          blank(i, j);
          i = j;
          continue;
        }
        instructions = true;
      }
      if (instructions && (importStarts.has(t.start) || esStarts.has(t.start))) {
        fail(i, "`import` precisa vir antes das instruções do roteiro.");
      }
    }

    if (t.text === "{") {
      // bloco solto no corpo da classe: inicialização estática
      if (frame.kind === "class" && !pending.has(i) && ["{", "}", ";"].includes(prev?.text ?? "")) rw.insert(t.start, "static ");
      frames.push(pending.get(i) ?? { kind: "other", name: "", hasSuper: false, after: "" });
      continue;
    }
    if (t.text === "}") {
      if (frames.length > 1) {
        const done = frames.pop()!;
        if (done.kind === "package") blank(i);
        else if (done.after) rw.insert(t.end, done.after);
      }
      continue;
    }
    if (handled.has(i)) continue;
    const es = esStarts.get(t.start);
    if (es !== undefined) {
      const esEnd = es.end;
      const renamed = options.moduleName?.(es.module);
      if (renamed !== undefined) rw.replace(es.moduleStart, es.moduleEnd, JSON.stringify(renamed));
      while (i + 1 < T.length && T[i + 1]!.start < esEnd) i++;
      continue;
    }
    const imported = importStarts.get(t.start);
    if (imported !== undefined) {
      const im = scanned.imports[imported]!;
      rw.replace(im.start, im.end, options.importText[imported] ?? "");
      while (i + 1 < T.length && T[i + 1]!.start < im.end) i++;
      continue;
    }
    if (prev?.text === ".") continue;

    if (t.text === "package" && frame.kind === "top") {
      let k = i + 1;
      while (k < T.length && text(k) !== "{") k++;
      if (k < T.length) {
        rw.replace(t.start, T[k]!.end, "");
        frames.push({ kind: "package", name: "", hasSuper: false, after: "" });
        i = k;
      }
      continue;
    }

    const declarationLevel = frame.kind !== "other";
    if (declarationLevel && memberPosition(i)) {
      // metadados: [Json(...)] e [Transient] viram comentário; [SWF], [Embed], [Event] somem
      if (t.text === "[") {
        const end = close(i);
        const tag = text(i + 1);
        if ((tag === "Json" || tag === "Transient") && (i + 2 === end || text(i + 2) === "(")) {
          const comment = metadata(i, end);
          metadataBefore.set(end + 1, [...(metadataBefore.get(i) ?? []), comment]);
          set(i, comment, end);
        } else {
          if (metadataBefore.has(i)) metadataBefore.set(end + 1, metadataBefore.get(i)!);
          blank(i, end);
        }
        i = end;
        continue;
      }
      if (MODIFIERS.has(t.text) || ["var", "const", "function", "class", "interface"].includes(t.text)) {
        declaration(i);
        if (handled.has(i)) continue;
      }
    }

    if (t.text === "with" && !declarationLevel && text(i + 1) === "(") {
      errors.push({ pos: t.start, message: "`with` não é suportado: guarde o objeto numa variável." });
    } else if (t.text === "namespace" && isName(T[i + 1])) {
      errors.push({ pos: t.start, message: "`namespace` customizado não é suportado." });
    } else if (t.text === "(") {
      arrow(i);
    } else if (t.text === "function") {
      func(i);
    } else if ((t.text === "var" || t.text === "const" || t.text === "let") && isName(T[i + 1])) {
      declarators(i + 1);
    } else if (t.text === "for") {
      forStatement(i);
    } else if (t.text === "try") {
      tryStatement(i);
    } else if (t.text === "new" && text(i + 1) === "<") {
      const ref = parseType(i + 2);
      const bracket = text(ref.next) === ">" ? ref.next + 1 : ref.next;
      if (text(bracket) === "[") {
        set(i, "(", bracket - 1);
        rw.insert(T[close(bracket)]!.end, ` as ${ref.type}[])`);
        i = bracket - 1;
      }
    } else if (t.text === "Vector" && text(i + 1) === "." && text(i + 2) === "<") {
      const ref = parseType(i);
      const element = ref.type.slice(0, -2);
      const construct = prev?.text === "new";
      if (construct) {
        blank(i - 1);
        if (text(ref.next) === "(") {
          const rest = close(ref.next) > ref.next + 1 ? ", " : "";
          set(i, `__vector<${element}>(${defaultFill(element)}${rest}`, ref.next);
          i = ref.next;
        } else {
          set(i, `__vector<${element}>(${defaultFill(element)})`, ref.next - 1);
          i = ref.next - 1;
        }
      } else if (text(ref.next) === "(") {
        set(i, `__toVector<${element}>`, ref.next - 1);
        i = ref.next - 1;
      }
    } else if (
      (t.text === "is" || t.text === "as") &&
      endsExpression(prev) &&
      (isName(T[i + 1]) || text(i + 1) === "*") &&
      text(i + 1) !== "const"
    ) {
      const ref = parseType(i + 1);
      if (t.text === "is") {
        set(i, "/*@is*/instanceof");
        set(i + 1, ref.value, ref.next - 1);
      } else {
        set(i + 1, `__As<typeof ${ref.value}>`, ref.next - 1);
      }
      i = ref.next - 1;
    }
  }

  rw.insert(0, `export {}; ${options.prelude}`);
  return { ...rw.apply(), errors, base, overrides };
}
