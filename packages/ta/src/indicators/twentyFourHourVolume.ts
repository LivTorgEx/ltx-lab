/** Milliseconds in the 24-hour window. */
const DAY_MS = 86_400_000;

/**
 * 24-hour volume: the sum of price × volume over the bars of the last 24
 * hours ending at the current bar's close (bars whose open time is at or
 * after close − 24 h). `intervalMs` is the bar length.
 */
export class TwentyFourHourVolume {
  private readonly intervalMs: number;
  private readonly entries: { time: number; value: number }[] = [];
  private total = 0;

  constructor(intervalMs: number) {
    this.intervalMs = intervalMs;
  }

  /** `value` is the bar's price × volume. */
  next(timestamp: number, value: number): number {
    this.entries.push({ time: timestamp, value });
    this.total += value;
    const from = timestamp + this.intervalMs - DAY_MS;
    while (this.entries.length > 0 && (this.entries[0]?.time ?? from) < from) {
      this.total -= this.entries.shift()?.value ?? 0;
    }
    return this.total;
  }
}
