/**
 * Loader do navegador: `.sts` (ou `.js` do `stsc`) referenciado direto na página, como um SWF.
 *
 *   <script src="dist/stagescript.browser.js"></script>
 *   <html-stage src="Main.sts" width="800" height="600" frame-rate="60"></html-stage>
 *   <script type="text/stagescript" src="Main.sts" data-target="page|#seletor"></script>
 *
 * Atributos das duas tags (os marcados com * também valem na tag do runtime, como padrão):
 *   sts-typecheck="false"*  modo rápido: não reporta erros de tipo. Os tipos continuam sendo baixados,
 *                          porque o `this.`/`Classe.` implícito e os casts saem do type checker.
 *   sts-errors="false"*     sem painel de erros (o console continua recebendo).
 *   sts-config="sts.config.json"  `{ packages, globals, frameRate, sources }`; só é buscado se o atributo existir.
 *   sts-packages='{"three":"three"}'  mapa de pacotes AS3 → módulos do importmap.
 *   sts-sources="game/Timer.sts ..."   pré-carga forçada (caminhos relativos à raiz das fontes).
 *   sts-root="src/"         raiz das fontes; padrão: deduzida do `package` do arquivo de entrada.
 * Só na tag do runtime: sts-compiler="url", sts-types="url", sts-manual (não inicia sozinho).
 *
 * Todas as entradas `.sts` da página e as classes de `sts-class` são compiladas juntas (uma por raiz),
 * para que palco e DOM enxerguem as mesmas classes e estáticos.
 */
import * as runtime from "./index";
import { extensionMessage, isSource, SOURCE_EXT, stripExtension } from "./compiler/extension";
import { DisplayObject } from "./display/DisplayObject";
import { HtmlObject } from "./html/HtmlObject";
import { HtmlStage } from "./html/HtmlStage";
import { Html } from "./html/Html";
import { run, type RunHandle } from "./run";
import { _findClass, _findName } from "./utils/registerClass";
import type { CompileOptions, CompileResult, Diagnostic } from "./compiler";

export interface CompilerApi {
  compileProject(options: CompileOptions): CompileResult;
  parseImports(source: string): string[];
}

export interface LoaderEnv {
  document: Document;
  /** pasta de `stagescript.compiler.js` e `stagescript-types.json` */
  baseUrl: string;
  /** texto do arquivo, ou `undefined` se não existe */
  fetchText(url: string): Promise<string | undefined>;
  loadCompiler(url: string): Promise<CompilerApi>;
  /** executa o módulo ES gerado e devolve o `default` */
  evaluate(code: string): Promise<unknown>;
  compilerUrl?: string;
  typesUrl?: string;
  typeCheck: boolean;
  showErrors: boolean;
}

export interface LoadResult {
  element: Element;
  root?: unknown;
  handle?: RunHandle;
}

interface StsConfig {
  packages?: CompileOptions["packages"];
  frameRate?: number;
  sources?: string[];
  globals?: Record<string, string>;
}

interface Job {
  element: Element;
  /** URL absoluta do `src` (ausente em código inline) */
  url?: string;
  inline?: string;
  /** nome da classe de um roteiro escrito na própria tag */
  scriptName?: string;
  /** `page`, um seletor, ou o próprio `<html-stage>` */
  target: string;
}

const SCRIPT = 'script[type="text/stagescript"]';
const RUNTIME_SHIM = "__stsRuntime";
/** Nomes que nunca são arquivos do usuário (evita 404 no console ao sondar o mesmo pacote). */
const BUILTINS = new Set(
  ("Array Object String Number Boolean Math Date RegExp Error TypeError RangeError ReferenceError SyntaxError " +
    "Function JSON Promise Map Set WeakMap WeakSet Symbol Infinity NaN Vector Class XML Uint8Array Uint16Array " +
    "Uint32Array Int8Array Int16Array Int32Array Float32Array Float64Array ArrayBuffer DataView URL " +
    "Element HTMLElement Node Document Window Image Audio Intl Proxy Reflect CustomEvent").split(" "),
);

/** Source map como comentário, com as fontes em URL absoluta, para o console do navegador. */
export function inlineSourceMap(code: string, map: string, url: (source: string) => string): string {
  const parsed = JSON.parse(map) as { sources: string[] };
  parsed.sources = parsed.sources.map(url);
  return `${code}\n//# sourceMappingURL=data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(parsed))}\n`;
}

/** Uma linha por diagnóstico: `arquivo:linha:coluna - mensagem`. */
export function formatDiagnostic(d: Diagnostic): string {
  return `${d.file}:${d.line}:${d.column} - ${d.message}`;
}

/** `package` e nome da classe pública de um fonte, sem compilar. */
export function describeSource(source: string): { packageName: string; className?: string } {
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  return {
    packageName: /^\s*package[ \t]+([\w$.]+)/m.exec(code)?.[1] ?? "",
    className: /\bpublic\s+(?:(?:final|dynamic)\s+)*class\s+([\w$]+)/.exec(code)?.[1],
  };
}

/** Arquivo sem `package`: um roteiro (ou, no código da tag, um erro que o compilador explica). */
const hasPackage = (source: string): boolean =>
  /(^|[;}\n])\s*package\b/.test(source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""));

/**
 * Num servidor sem distinção de caixa, `fetch("ENEMY.sts")` devolve `Enemy.sts`: o arquivo pedido
 * não existe quando o que veio declara esse mesmo nome com outra caixa. Um roteiro não declara o
 * próprio nome (`var bola` em `Bola.sts` é normal): para ele, quem compara é o `preload`.
 */
export function isCaseMismatch(source: string, name: string): boolean {
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  const names = (keywords: string): string[] =>
    Array.from(code.matchAll(new RegExp(`\\b(?:${keywords})\\s+([\\w$]+)`, "g")), (m) => m[1]!);
  if (!hasPackage(source)) return false;
  const types = names("class|interface");
  const declared = types.length ? types : names("function|const|var");
  return !declared.includes(name) && declared.some((d) => d.toLowerCase() === name.toLowerCase());
}

/** A raiz das fontes é a pasta do arquivo de entrada menos o caminho do seu `package`. */
export function findRootUrl(entryUrl: string, source: string): string {
  const directory = new URL(".", entryUrl).href;
  const { packageName } = describeSource(source);
  if (!packageName) return directory;
  const suffix = `/${packageName.split(".").join("/")}/`;
  return directory.endsWith(suffix) ? directory.slice(0, -suffix.length + 1) : directory;
}

/** Módulos do importmap viram pacotes AS3 quando o nome é um identificador (`three` → `import three.Scene`). */
export function packagesFromImportMap(doc: Document): Record<string, string> {
  const out: Record<string, string> = {};
  for (const script of Array.from(doc.querySelectorAll('script[type="importmap"]'))) {
    try {
      for (const name of Object.keys(JSON.parse(script.textContent || "{}").imports ?? {})) {
        if (/^[A-Za-z_$][\w$]*$/.test(name) && name !== "stagescript") out[name] = name;
      }
    } catch {
      /* o navegador já reclama de um importmap inválido */
    }
  }
  return out;
}

/** Módulo ES que reexporta a instância única do runtime, para o `import ... from "stagescript"` do código gerado. */
export function runtimeShim(): string {
  (globalThis as any)[RUNTIME_SHIM] = runtime;
  return `export const { ${Object.keys(runtime).join(", ")} } = globalThis.${RUNTIME_SHIM};\n`;
}

/** Troca `"stagescript"` pelo shim e torna absolutos os especificadores relativos. */
export function rewriteSpecifiers(code: string, shimUrl: string, baseUrl: string): string {
  return code.replace(
    /^(import\s+(?:[^"'\n]*?\bfrom\s+)?)(["'])([^"'\n]+)\2/gm,
    (all, head: string, _quote, specifier: string) => {
      if (specifier === "stagescript") return head + JSON.stringify(shimUrl);
      return /^\.{0,2}\//.test(specifier) ? head + JSON.stringify(new URL(specifier, baseUrl).href) : all;
    },
  );
}

export function createLoader(env: LoaderEnv) {
  const doc = env.document;
  const pageUrl = doc.baseURI;
  const files = new Map<string, Promise<string | undefined>>();
  const read = (url: string): Promise<string | undefined> => {
    let found = files.get(url);
    if (!found) files.set(url, (found = env.fetchText(url)));
    return found;
  };
  /** entrada já compilada → nome qualificado da classe (reuso em `<html-stage>` criados depois) */
  const compiled = new Map<string, string>();
  const compiledKeys = new WeakMap<Job, { key: string; name: string }>();
  let compiler: Promise<CompilerApi> | undefined;
  let types: Promise<Record<string, string>> | undefined;

  const loadCompiler = (): Promise<CompilerApi> =>
    (compiler ??= env.loadCompiler(env.compilerUrl ?? new URL("stagescript.compiler.js", env.baseUrl).href));
  const loadTypes = (): Promise<Record<string, string>> =>
    (types ??= (async () => {
      const url = env.typesUrl ?? new URL("stagescript-types.json", env.baseUrl).href;
      const text = await env.fetchText(url);
      if (text === undefined) throw new Error(`Tipos do runtime não encontrados: ${url}`);
      return JSON.parse(text) as Record<string, string>;
    })());

  const display = (url: string): string => {
    const base = new URL(".", pageUrl).href;
    return url.startsWith(base) ? url.slice(base.length) : url;
  };

  function report(element: Element, message: string): void {
    console.error(message);
    if (!env.showErrors || element.getAttribute("sts-errors") === "false" || !doc.body) return;
    const inside = element.localName === "html-stage";
    const host = inside ? element : doc.body;
    let panel = Array.from(host.children).find((c) => c.hasAttribute("data-sts-errors")) as HTMLElement | undefined;
    if (!panel) {
      panel = doc.createElement("pre");
      panel.setAttribute("data-sts-errors", "");
      panel.title = "Clique para fechar";
      panel.style.cssText =
        // sem canvas o palco não tem tamanho: o painel ocupa o próprio lugar
        `position:${!inside ? "fixed" : element.querySelector("canvas") ? "absolute" : "static"};left:0;top:0;right:0;max-height:100%;overflow:auto;margin:0;` +
        "padding:8px 12px;box-sizing:border-box;background:rgba(40,0,0,.92);color:#ffb4b4;" +
        "font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;text-align:left;z-index:2147483647";
      panel.addEventListener("click", (e) => {
        e.stopPropagation();
        panel!.remove();
      });
      host.appendChild(panel);
    }
    panel.textContent += message + "\n";
  }

  const fail = (element: Element, error: unknown): void =>
    report(element, error instanceof Error ? `${error.name}: ${error.message}` : String(error));

  async function readConfig(jobs: Job[]): Promise<Required<StsConfig>> {
    const config: Required<StsConfig> = { packages: packagesFromImportMap(doc), frameRate: 0, sources: [], globals: {} };
    for (const { element } of jobs) {
      const path = element.getAttribute("sts-config");
      if (path) {
        const url = new URL(path, pageUrl).href;
        const text = await read(url);
        if (text === undefined) throw new Error(`sts-config não encontrado: ${display(url)}`);
        let found: StsConfig;
        try {
          found = JSON.parse(text) as StsConfig;
        } catch (error) {
          throw new Error(`${display(url)} inválido: ${(error as Error).message}`);
        }
        Object.assign(config.packages, found.packages);
        Object.assign(config.globals, found.globals);
        config.sources.push(...(found.sources ?? []));
        config.frameRate = found.frameRate ?? config.frameRate;
      }
      const packages = element.getAttribute("sts-packages");
      if (packages) Object.assign(config.packages, JSON.parse(packages));
      config.sources.push(...(element.getAttribute("sts-sources") ?? "").split(/[\s,]+/).filter(Boolean));
    }
    const unknown = config.sources.find((file) => !isSource(file));
    if (unknown) throw new Error(extensionMessage(unknown));
    return config;
  }

  /**
   * `readFile` do compilador é síncrono: compila "a seco" (sem tipos, rápido), anota o que ele pediu,
   * busca em paralelo e repete até não faltar nada. Assim a resolução é a do próprio compilador,
   * inclusive classes do mesmo pacote usadas sem `import`.
   */
  async function preload(
    api: CompilerApi,
    root: string,
    options: Omit<CompileOptions, "readFile">,
    sources: Map<string, string | undefined>,
    extra: string[],
  ): Promise<void> {
    const imported = new Set<string>([options.entry, ...extra]);
    // nomes que não vale a pena sondar: membros declarados e classes que já têm arquivo conhecido
    const known = new Set<string>();
    const variables = new Set<string>();
    const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1, -SOURCE_EXT.length);
    const note = (source: string): void => {
      for (const [, name] of source.matchAll(/\b(?:var|const|function)\s+(?:(?:get|set)\s+)?([A-Za-z_$][\w$]*)/g)) {
        (/^[A-Z]/.test(name!) ? known : variables).add(name!);
      }
      for (const name of api.parseImports(source)) {
        // do runtime (ou de um pacote que nunca resolve): não há arquivo para buscar
        if (!/^(stagescript|flash|com\.adobe)\./.test(name) && !name.endsWith("*")) imported.add(name.replace(/\./g, "/") + SOURCE_EXT);
      }
    };
    for (const source of sources.values()) if (source !== undefined) note(source);
    let wanted = [...extra];
    for (;;) {
      await Promise.all(
        wanted.map(async (path) => {
          let text = sources.get(path);
          if (!sources.has(path)) {
            text = await read(new URL(path, root).href);
            if (text !== undefined && isCaseMismatch(text, fileName(path))) text = undefined;
            // roteiro: o mesmo conteúdo já carregado num caminho que só muda na caixa
            if (
              text !== undefined &&
              !hasPackage(text) &&
              [...sources].some(([other, found]) => found === text && other !== path && other.toLowerCase() === path.toLowerCase())
            ) {
              text = undefined;
            }
          }
          sources.set(path, text);
          if (text === undefined) return;
          known.add(fileName(path));
          note(text);
        }),
      );
      const missing = new Set<string>();
      api.compileProject({
        ...options,
        typeFiles: {},
        typeCheck: false,
        readFile: (path) => {
          if (!sources.has(path)) {
            const name = fileName(path);
            const candidate = /^[A-Z]/.test(name) && !BUILTINS.has(name) && !(name in runtime) && !known.has(name);
            if (candidate || imported.has(path)) missing.add(path);
          }
          return sources.get(path);
        },
      });
      for (const path of imported) known.add(fileName(path));
      // pastas que já têm fonte são pacotes de verdade, mesmo que uma variável tenha o mesmo nome
      const folder = (path: string): string => path.slice(0, path.lastIndexOf("/") + 1);
      const folders = new Set([...sources].flatMap(([path, text]) => (text === undefined ? [] : [folder(path)])));
      // sondagens: um candidato por nome a cada rodada, na ordem de precedência do compilador
      const probed = new Set<string>();
      wanted = [...missing].filter((path) => {
        const name = fileName(path);
        if (imported.has(path)) return true;
        // `Event.ENTER_FRAME` e `obj.PROP` parecem nomes qualificados: pacote não é classe nem variável
        const [first, ...rest] = path.split("/");
        if (rest.length && !folders.has(folder(path)) && (/^[A-Z]/.test(first!) || variables.has(first!) || /^[A-Z0-9_]{2,}$/.test(name))) return false;
        return !known.has(name) && !probed.has(path) && !probed.has(name) && !!probed.add(name);
      });
      if (!wanted.length) return;
    }
  }

  /** Compila de uma vez as entradas de uma mesma raiz mais as classes extras (`sts-class`). */
  async function compile(
    root: string,
    jobs: Job[],
    entries: { path: string; source?: string }[],
    extra: string[],
    config: Required<StsConfig>,
  ): Promise<boolean> {
    const api = await loadCompiler();
    const names = [...new Set([...entries.map((e) => e.path), ...extra.map((n) => n.replace(/\./g, "/") + SOURCE_EXT)])];
    const sources = new Map<string, string | undefined>();
    for (const e of entries) if (e.source !== undefined) sources.set(e.path, e.source);

    // entrada virtual que importa tudo; nomes simples repetidos vão para um arquivo seguinte
    const groups: { path: string; seen: Set<string> }[][] = [[]];
    for (const path of names) {
      const simple = path.slice(path.lastIndexOf("/") + 1, -SOURCE_EXT.length);
      let group = groups.find((g) => !g.some((i) => i.seen.has(simple)));
      if (!group) groups.push((group = []));
      group.push({ path, seen: new Set([simple]) });
    }
    groups.forEach((group, n) => {
      const imports = group.map((i) => `import ${stripExtension(i.path).replace(/\//g, ".")};`);
      if (n + 1 < groups.length) imports.push(`import StsEntry${n + 1}__;`);
      sources.set(`StsEntry${n}__${SOURCE_EXT}`, `package { ${imports.join(" ")} public class StsEntry${n}__ {} }`);
    });

    const element = jobs[0]!.element;
    const options = {
      entry: `StsEntry0__${SOURCE_EXT}`,
      runtimeModule: "stagescript",
      format: "esm" as const,
      packages: config.packages,
      globals: config.globals,
      preferGlobals: true,
    };
    await preload(api, root, { ...options, typeFiles: {} }, sources, [...config.sources, ...names]);
    const typeCheck = env.typeCheck && !jobs.every((j) => j.element.getAttribute("sts-typecheck") === "false");
    const result = api.compileProject({
      ...options,
      typeFiles: await loadTypes(),
      typeCheck,
      readFile: (path) => sources.get(path),
    });
    let failed = false;
    for (const d of result.diagnostics) {
      const virtual = d.file.startsWith("StsEntry");
      const inline = jobs.some((j) => j.inline !== undefined) && entries.some((e) => e.path === d.file && e.source !== undefined);
      const file = virtual ? display(pageUrl) || "index.html" : inline ? `inline:${d.file}` : display(new URL(d.file, root).href);
      const line = formatDiagnostic({ ...d, file, ...(virtual ? { line: 1, column: 1 } : {}) });
      if (d.severity === "warning") console.warn(line);
      else {
        failed = true;
        report(element, line);
      }
    }
    if (failed) return false;
    const code = result.map
      ? inlineSourceMap(result.code, result.map, (source) => {
          const inline = entries.some((e) => e.path === source && e.source !== undefined);
          return inline ? `inline:${source}` : new URL(source, root).href;
        })
      : result.code;
    await env.evaluate(code);
    return true;
  }

  function instantiate(job: Job, documentClass: unknown, frameRate: number): LoadResult {
    const { element, target } = job;
    const result: LoadResult = { element };
    if (typeof documentClass !== "function") throw new TypeError("O módulo não exporta uma document class.");
    const isStage = element.localName === "html-stage";
    const attribute = (name: string): number | undefined => {
      const value = element.getAttribute(name);
      return value ? Number(value.replace("#", "0x")) : undefined;
    };
    const rate = attribute("frame-rate") ?? (frameRate || undefined);

    if (documentClass.prototype instanceof HtmlObject) {
      // classe de DOM: liga ao elemento alvo pelo `attachAll` do fim
      const host = target === "page" ? doc.body : doc.querySelector(target);
      if (!host) throw new Error(`Nenhum elemento corresponde a "${target}".`);
      const name = _findName(documentClass);
      if (name) host.setAttribute("sts-class", name);
      return result;
    }
    if (!(documentClass.prototype instanceof DisplayObject)) return result; // só registra classes

    const options = {
      frameRate: rate,
      width: attribute("width"),
      height: attribute("height"),
      backgroundColor: attribute("background-color") ?? attribute("data-background-color"),
    };
    for (const key of Object.keys(options) as (keyof typeof options)[]) if (options[key] === undefined) delete options[key];

    let canvas: HTMLCanvasElement | null = null;
    let pageMode = false;
    if (!isStage && target === "page") pageMode = true;
    else {
      const host = isStage ? element : doc.querySelector(target);
      if (!host) throw new Error(`Nenhum elemento corresponde a "${target}".`);
      canvas = host.localName === "canvas" ? (host as HTMLCanvasElement) : host.querySelector(":scope > canvas");
      if (!canvas) {
        canvas = doc.createElement("canvas");
        canvas.width = options.width ?? ((!isStage && host.clientWidth) || 550);
        canvas.height = options.height ?? ((!isStage && host.clientHeight) || 400);
        canvas.style.display = "block";
        host.appendChild(canvas);
      }
    }
    const handle = run(documentClass as new () => DisplayObject, canvas, { ...options, pageMode });
    result.handle = handle;
    result.root = handle.root;
    if (isStage) Html.wrap<HtmlStage>(element)._setDisplayStage(handle.stage);
    (element as any).stsStage = handle.stage;
    (element as any).stsRoot = handle.root;
    return result;
  }

  /** Carrega, compila e executa um lote de tags. */
  async function load(jobs: Job[]): Promise<LoadResult[]> {
    const ready: { job: Job; documentClass: () => Promise<unknown> }[] = [];
    const roots = new Map<string, { jobs: Job[]; entries: { path: string; source?: string }[] }>();
    let config: Required<StsConfig>;
    try {
      config = await readConfig(jobs);
    } catch (error) {
      fail(jobs[0]!.element, error);
      return [];
    }
    if (config.frameRate) runtime.Html.document.frameRate = config.frameRate;

    for (const job of jobs) {
      try {
        const rootAttribute = job.element.getAttribute("sts-root");
        const forcedRoot = rootAttribute ? new URL(rootAttribute.replace(/\/?$/, "/"), pageUrl).href : undefined;
        let source = job.inline;
        if (job.url) {
          const file = job.url.replace(/[?#].*$/, "");
          if (/\.[cm]?js($|[?#])/.test(job.url)) {
            // pré-compilado pelo `stsc` (esm): não carrega o compilador
            const code = await read(job.url);
            if (code === undefined) throw new Error(`Arquivo não encontrado: ${display(job.url)}`);
            const iife = /^var [\w$]+ = (?=\(\(\) => \{)/.exec(code);
            const esm = iife ? `export default ${code.slice(iife[0].length)}` : code;
            ready.push({ job, documentClass: () => env.evaluate(esm) });
            continue;
          }
          if (!isSource(file)) throw new Error(extensionMessage(display(file)));
          source = await read(job.url);
          if (source === undefined) throw new Error(`Arquivo não encontrado: ${display(job.url)}`);
        }
        const { packageName, className } = describeSource(source!);
        let root: string;
        let path: string;
        let name: string;
        if (job.url) {
          root = forcedRoot ?? findRootUrl(job.url, source!);
          path = job.url.startsWith(root) ? job.url.slice(root.length).replace(/[?#].*$/, "") : job.url.slice(job.url.lastIndexOf("/") + 1);
          name = stripExtension(path).replace(/\//g, ".");
        } else {
          const simple = className ?? (hasPackage(source!) ? undefined : job.scriptName);
          if (!simple) throw new Error("O código inline precisa declarar uma `public class`.");
          root = forcedRoot ?? new URL(".", pageUrl).href;
          name = packageName ? `${packageName}.${simple}` : simple;
          path = name.replace(/\./g, "/") + SOURCE_EXT;
        }
        const key = job.url ?? `inline:${source}`;
        ready.push({
          job,
          documentClass: async () => {
            const found = compiled.get(key);
            return found ? _findClass(found) : undefined;
          },
        });
        if (compiled.has(key)) continue;
        let group = roots.get(root);
        if (!group) roots.set(root, (group = { jobs: [], entries: [] }));
        group.jobs.push(job);
        group.entries.push(job.url ? { path } : { path, source });
        compiledKeys.set(job, { key, name });
      } catch (error) {
        fail(job.element, error);
      }
    }

    const linked = Array.from(doc.querySelectorAll("[sts-class]"), (e) => e.getAttribute("sts-class")!).filter((n) => !_findClass(n));
    let extra = [...new Set(linked)];
    let broken = false;
    for (const [root, group] of roots) {
      try {
        if (!(await compile(root, group.jobs, group.entries, extra, config))) broken = true;
        else {
          for (const job of group.jobs) {
            const info = compiledKeys.get(job)!;
            compiled.set(info.key, info.name);
          }
        }
      } catch (error) {
        broken = true;
        fail(group.jobs[0]!.element, error);
      }
      extra = []; // as classes de `sts-class` pertencem à primeira raiz
    }

    const results: LoadResult[] = [];
    for (const { job, documentClass } of ready) {
      try {
        const cls = await documentClass();
        // sem classe: a compilação falhou e o erro já foi mostrado
        if (cls !== undefined) results.push(instantiate(job, cls, config.frameRate));
      } catch (error) {
        fail(job.element, error);
      }
    }

    try {
      Html.attachAll();
    } catch (error) {
      // depois de um erro de compilação, as classes ausentes são consequência dele
      if (!broken || !(error instanceof ReferenceError)) fail(doc.body, error);
    }
    for (const { element, handle, root } of results) {
      element.dispatchEvent(new (doc.defaultView!.CustomEvent)("sts-ready", { bubbles: true, detail: { stage: handle?.stage, root } }));
    }
    return results;
  }
  function jobFor(element: Element): Job | undefined {
    const src = element.getAttribute("src");
    const url = src ? new URL(src, pageUrl).href : undefined;
    if (element.localName === "html-stage") return url ? { element, url, target: "" } : undefined;
    const target = element.getAttribute("data-target") || "page";
    return url ? { element, url, target } : { element, inline: element.textContent ?? "", target };
  }

  const queued = new WeakSet<Element>();
  /** alguma tag já pediu carregamento: é a partir dela que as classes de `sts-class` são compiladas */
  let requested = false;
  /** roteiros escritos na própria tag: `Inline1`, `Inline2`... na ordem da página */
  let inlineScripts = 0;
  let pending: Job[] = [];
  let chain: Promise<LoadResult[]> = Promise.resolve([]);

  /** Junta num lote as tags pedidas no mesmo tick. */
  function add(element: Element): Promise<LoadResult[]> {
    if (queued.has(element)) return chain;
    const job = jobFor(element);
    if (!job) return chain;
    queued.add(element);
    requested = true;
    if (job.inline !== undefined && !hasPackage(job.inline) && !describeSource(job.inline).className) {
      job.scriptName = `Inline${++inlineScripts}`;
    }
    pending.push(job);
    if (pending.length === 1) {
      chain = chain.then(async () => {
        const batch = pending;
        pending = [];
        return batch.length ? load(batch) : [];
      });
    }
    return chain;
  }

  /** `<html-stage>` como custom element; sair da página para o palco. */
  function defineElement(): void {
    const view = doc.defaultView as (Window & typeof globalThis) | null;
    if (!view?.customElements || view.customElements.get("html-stage")) return;
    view.customElements.define(
      "html-stage",
      class extends view.HTMLElement {
        connectedCallback(): void {
          if (!this.style.display) this.style.display = "inline-block";
          if (!this.style.position) this.style.position = "relative";
          void add(this);
        }
        disconnectedCallback(): void {
          queueMicrotask(() => {
            if (this.isConnected) return;
            (this as any).stsStage?._dispose();
            (this as any).stsStage = undefined;
            queued.delete(this);
          });
        }
      },
    );
  }

  /** Sem script nem palco, nada compila as classes pedidas por `sts-class`: a página ficaria muda. */
  function warnUnloaded(): void {
    for (const element of Array.from(doc.querySelectorAll("[sts-class]"))) {
      const name = element.getAttribute("sts-class")!;
      if (_findClass(name)) continue;
      console.warn(
        `sts-class="${name}": a classe não foi carregada. A página precisa de um <script type="text/stagescript"> ` +
          `ou de um <html-stage src="...">: é a partir dele que o código é compilado.`,
      );
    }
  }

  /** Processa a página: tags `text/stagescript`, `<html-stage>` e `sts-class`. */
  function start(): Promise<LoadResult[]> {
    for (const script of Array.from(doc.querySelectorAll(SCRIPT))) void add(script);
    defineElement();
    for (const stage of Array.from(doc.querySelectorAll("html-stage[src]"))) void add(stage);
    if (!requested) warnUnloaded();
    return chain;
  }

  return { load: add, start, whenReady: () => chain };
}
