// places.ts: how many calls to one service run at once: a place for each, and a queue for the rest, so a grid of
// pictures never opens a connection apiece.

/** A number of places, taken in the order they were asked for. */
export class Places {
  #free: number;
  readonly #waiting = new Set<() => void>();

  /**
   * Creates the places.
   *
   * @param count - How many.
   */
  constructor(count: number) {
    this.#free = count;
  }

  /**
   * Takes a place, waiting for one if none is free.
   *
   * @param signal - Gives up the wait.
   * @returns Gives the place back; calling it again does nothing.
   * @throws The signal's reason, when it aborts first.
   */
  async take(signal: AbortSignal): Promise<() => void> {
    signal.throwIfAborted();
    if (this.#free > 0) this.#free -= 1;
    else {
      await new Promise<void>((resolve, reject) => {
        const turn = () => {
          signal.removeEventListener("abort", leave);
          resolve();
        };
        const leave = () => {
          this.#waiting.delete(turn);
          reject(signal.reason as Error);
        };
        this.#waiting.add(turn);
        signal.addEventListener("abort", leave, { once: true });
      });
    }
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const [next] = this.#waiting;
      if (next === undefined) {
        this.#free += 1;
        return;
      }
      this.#waiting.delete(next);
      next();
    };
  }
}
