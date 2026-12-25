import type { FrameLabel } from "../FrameLabel";

/** Posição de um rótulo: número do quadro (base 1) ou tempo em segundos. */
export type LabelPosition = number | { frame: number } | { time: number };

/** API de linha do tempo comum a `MovieClip` (canvas) e `HtmlMovieClip` (página). */
export interface ITimeline {
  readonly currentFrame: number;
  readonly totalFrames: number;
  readonly framesLoaded: number;
  readonly currentLabel: string | null;
  readonly currentFrameLabel: string | null;
  readonly currentLabels: FrameLabel[];
  readonly isPlaying: boolean;
  /** segundos */
  readonly duration: number;
  currentTime: number;
  frameRate: number;
  loop: boolean;
  playbackRate: number;
  play(): void;
  stop(): void;
  gotoAndPlay(frame: number | string, scene?: string | null): void;
  gotoAndStop(frame: number | string, scene?: string | null): void;
  gotoTimeAndPlay(seconds: number): void;
  gotoTimeAndStop(seconds: number): void;
  nextFrame(): void;
  prevFrame(): void;
  addFrameScript(...args: (number | (() => void) | null)[]): void;
  addLabel(name: string, position: LabelPosition): void;
}
