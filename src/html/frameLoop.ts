/** Laço de ENTER_FRAME da página. Interno. */
import { Event } from "../events/Event";
import type { EventDispatcher } from "../events/EventDispatcher";

export const frameState = { frameRate: 60 };
const listeners = new Set<EventDispatcher>();
let running = false;
let last = 0;

function schedule(): void {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(tick);
  else setTimeout(() => tick(Date.now()), 1000 / frameState.frameRate);
}

function tick(time: number): void {
  if (!listeners.size) {
    running = false;
    return;
  }
  schedule(); // antes do quadro: um erro num listener não derruba o laço
  // folga de 1 ms para o jitter do requestAnimationFrame
  if (time - last >= 1000 / frameState.frameRate - 1) {
    last = time;
    for (const target of [...listeners]) target.dispatchEvent(new Event(Event.ENTER_FRAME));
  }
}

export function watchFrames(target: EventDispatcher, active: boolean): void {
  if (!active) listeners.delete(target);
  else {
    listeners.add(target);
    if (!running) {
      running = true;
      schedule();
    }
  }
}
