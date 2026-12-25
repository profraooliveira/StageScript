import { createElement, useEffect, useRef, type CSSProperties, type ReactElement } from "react";
import { __reactBridge, run, type DisplayObject, type RunHandle, type Stage } from "stagescript";

export interface StsStageProps<T extends DisplayObject = DisplayObject> {
  /** classe `.sts` ou TS que estende `Sprite` */
  documentClass: new () => T;
  width?: number;
  height?: number;
  frameRate?: number;
  /** 0xRRGGBB */
  backgroundColor?: number;
  /** chamado a cada palco criado (duas vezes em StrictMode: o primeiro é descartado) */
  onReady?: (stage: Stage, root: T) => void;
  className?: string;
  style?: CSSProperties;
}

/** Tira do palco a árvore inteira e deixa de entregar ENTER_FRAME a ela. */
function release(object: any): void {
  __reactBridge.broadcast.delete(object);
  for (let i = 0; i < (object.numChildren ?? 0); i++) release(object.getChildAt(i));
}

function destroy(app: RunHandle, host: HTMLElement): void {
  try {
    if (app.root.parent === app.stage) app.stage.removeChild(app.root);
  } finally {
    release(app.root);
    app.stop();
    // o que foi sobreposto ao palco (ReactComponent.overlay) sai junto com ele
    for (const child of Array.from(host.children)) {
      for (const node of [child, ...Array.from(child.querySelectorAll("*"))]) __reactBridge.wrappers.get(node)?._leave();
      child.remove();
    }
  }
}

/**
 * Palco canvas dentro do React. O `div` é do React; o canvas dentro dele é do palco.
 * Trocar `documentClass`, `width` ou `height` recria o palco; `frameRate` e `backgroundColor`
 * mudam o palco existente.
 */
export function StsStage<T extends DisplayObject>(props: StsStageProps<T>): ReactElement {
  const { documentClass, width = 550, height = 400, frameRate, backgroundColor, className, style } = props;
  const host = useRef<HTMLDivElement>(null);
  const app = useRef<RunHandle<T> | null>(null);
  const onReady = useRef(props.onReady);
  onReady.current = props.onReady;

  useEffect(() => {
    const element = host.current!;
    const canvas = element.appendChild(element.ownerDocument.createElement("canvas"));
    canvas.width = width;
    canvas.height = height;
    const options = { width, height, ...(frameRate === undefined ? {} : { frameRate }), ...(backgroundColor === undefined ? {} : { backgroundColor }) };
    const created = (app.current = run(documentClass, canvas, options));
    const dispose = (): void => {
      app.current = null;
      destroy(created, element);
    };
    try {
      onReady.current?.(created.stage, created.root);
    } catch (error) {
      dispose();
      throw error;
    }
    return dispose;
  }, [documentClass, width, height]);

  useEffect(() => {
    const stage = app.current?.stage;
    if (!stage) return;
    if (frameRate !== undefined) stage.frameRate = frameRate;
    if (backgroundColor !== undefined) stage.color = backgroundColor;
  }, [frameRate, backgroundColor]);

  return createElement("div", { ref: host, className, style: { position: "relative", ...style } });
}
