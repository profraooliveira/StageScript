const startedAt = performance.now();

/** Milissegundos desde que o runtime foi carregado. */
export function getTimer(): number {
  return Math.floor(performance.now() - startedAt);
}
