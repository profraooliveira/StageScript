/// <reference types="node" />
/** `stagescript/vite`: `import Main from "./Main.sts"` em qualquer projeto Vite. */
import type { Plugin } from "vite";
import { compileFromFs, formatDiagnostic, type FsCompileOptions } from "./tooling/compileFromFs";
import { isSource } from "./compiler/extension";

export type StageScriptPluginOptions = Pick<FsCompileOptions, "root" | "typeCheck" | "packages" | "globals" | "typeFiles">;

export default function stagescript(options: StageScriptPluginOptions = {}): Plugin {
  return {
    name: "stagescript",
    enforce: "pre",

    load(id) {
      const [file, query = ""] = id.split("?") as [string, string?];
      if (/(^|&)(raw|url|inline)\b/.test(query)) return null;
      if (!isSource(file)) return null;
      const result = compileFromFs(file, { ...options, format: "esm" });
      for (const source of result.files) if (source !== file) this.addWatchFile(source);
      const errors = result.diagnostics.filter((d) => d.severity === "error");
      for (const d of result.diagnostics) if (d.severity === "warning") this.warn(formatDiagnostic(d));
      const first = errors[0];
      if (first) {
        this.error({
          message: errors.map((d) => formatDiagnostic(d)).join("\n"),
          id: first.file,
          loc: { file: first.file, line: first.line, column: first.column - 1 },
        });
      }
      return { code: result.code, map: result.map ?? null };
    },

    // as classes de um projeto vão juntas num só módulo: qualquer `.sts` salvo recarrega a página
    hotUpdate({ file, timestamp }) {
      if (!isSource(file) && !file.endsWith("/sts.config.json")) return;
      const graph = this.environment.moduleGraph;
      const seen = new Set<never>();
      for (const [id, module] of graph.idToModuleMap) {
        if (isSource(id.split("?")[0]!)) graph.invalidateModule(module, seen, timestamp, true);
      }
      if (this.environment.name === "client") this.environment.hot.send({ type: "full-reload" });
      return [];
    },
  };
}
