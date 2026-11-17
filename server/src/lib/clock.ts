// One clock for routes and jobs, so tests can pin the time (no `new Date()` in handlers).
let clock: () => Date = () => new Date();

export function now(): Date {
  return clock();
}

/** Tests only: replace the clock; returns a function that restores the previous one. */
export function setClock(next: () => Date): () => void {
  const prev = clock;
  clock = next;
  return () => {
    clock = prev;
  };
}
