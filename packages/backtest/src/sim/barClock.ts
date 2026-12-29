/**
 * The bar a run is processing, shared by the books and the result log so
 * that every record carries the `bar_time` of the bar that produced it (see
 * `result.ts`).
 *
 * - The runner enters the first bar before the startup run and each bar
 *   before its fills; the bar stays current through its close and, for the
 *   last bar, through the end of the run.
 * - Before any bar is entered (a book used on its own) a record's bar is its
 *   own time.
 */
export class BarClock {
  private current: number | null = null;

  /** From now on records belong to the bar that opens at `barTime` (ms). */
  enter(barTime: number): void {
    this.current = barTime;
  }

  /** The bar time of a record made now at `time` (ms). */
  barOf(time: number): number {
    return this.current ?? time;
  }
}
