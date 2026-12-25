import { DisplayObject } from "./display/DisplayObject";
import { Stage, type StageOptions } from "./display/Stage";
import { StageAlign } from "./display/StageAlign";
import { StageScaleMode } from "./display/StageScaleMode";

export type DocumentClass<T extends DisplayObject = DisplayObject> = new () => T;

export interface RunOptions extends StageOptions {
  /** O palco ocupa a janela inteira (canvas fixo, `noScale`, alinhado no topo à esquerda) e dispara RESIZE. */
  pageMode?: boolean;
}

export interface RunHandle<T extends DisplayObject = DisplayObject> {
  stage: Stage;
  /** A instância da document class. */
  root: T;
  /** Para o laço de quadros e solta os listeners do DOM. */
  stop(): void;
}

function resolveCanvas(target: HTMLCanvasElement | string): HTMLCanvasElement {
  if (typeof target !== "string") return target;
  if (typeof document === "undefined") throw new Error(`run: não há documento para o seletor "${target}"`);
  const found = document.querySelector(target);
  if (!found) throw new Error(`run: nenhum elemento corresponde a "${target}"`);
  if (found.tagName !== "CANVAS") throw new TypeError(`run: "${target}" não é um <canvas>`);
  return found as HTMLCanvasElement;
}

/**
 * Cria o `Stage`, instancia a document class, adiciona ao palco e inicia o laço.
 * Sem canvas roda "headless"; em `pageMode` sem canvas, um é criado no `<body>`.
 * Como no Flash, `stage` e `root` já valem no construtor da document class.
 */
export function run<T extends DisplayObject>(
  documentClass: DocumentClass<T>,
  target?: HTMLCanvasElement | string | null,
  options: RunOptions = {},
): RunHandle<T> {
  let canvas = target ? resolveCanvas(target) : undefined;
  let created: HTMLCanvasElement | null = null;
  if (options.pageMode) {
    if (!canvas && typeof document !== "undefined") {
      canvas = created = document.body.appendChild(document.createElement("canvas"));
    }
    if (canvas) {
      Object.assign(canvas.style, {
        position: "fixed", left: "0", top: "0", width: "100%", height: "100%", display: "block",
      });
    }
  }

  const frameRate = options.frameRate ?? (documentClass as { stsFrameRate?: number }).stsFrameRate;
  const stage = new Stage(canvas, frameRate === undefined ? options : { ...options, frameRate });
  if (options.pageMode) {
    stage.align = StageAlign.TOP_LEFT;
    stage.scaleMode = StageScaleMode.NO_SCALE;
  }

  DisplayObject._nextDocumentStage = stage;
  let root: T;
  try {
    root = new documentClass();
    stage.addChild(root);
  } catch (error) {
    stage._dispose();
    created?.remove();
    throw error;
  } finally {
    DisplayObject._nextDocumentStage = null;
  }
  stage._start();

  return {
    stage,
    root,
    stop: () => stage._dispose(),
  };
}
