import { RollingWindow, SeriesRoc, SeriesRsi } from "./rollingWindow";

/**
 * Connors RSI: the average of RSI(close), RSI of the up/down streak and the
 * percent rank of the one-bar rate of change.
 *
 * The streak counts consecutive rising (+1, +2, ...) or falling (−1, −2, ...)
 * closes and is 0 on an unchanged close; the first bar, without a previous
 * close, starts a falling streak (Pine's comparisons with `na` are false).
 * The percent rank is the share of the previous `rocLength` rates that are
 * less than or equal to the current one.
 */
export class ConnorsRsi {
  private readonly rsi: SeriesRsi;
  private readonly streakRsi: SeriesRsi;
  private readonly roc = new SeriesRoc(1);
  private readonly rocs: RollingWindow;
  private readonly rocLength: number;
  private previousClose: number | undefined;
  private streak = 0;

  constructor(rsiLength: number, upDownLength: number, rocLength: number) {
    this.rsi = new SeriesRsi(rsiLength);
    this.streakRsi = new SeriesRsi(upDownLength);
    this.rocLength = Math.max(1, rocLength);
    this.rocs = new RollingWindow(this.rocLength + 1);
  }

  next(close: number): number | undefined {
    const previous = this.previousClose;
    this.previousClose = close;
    if (previous !== undefined && close === previous) {
      this.streak = 0;
    } else if (previous !== undefined && close > previous) {
      this.streak = this.streak <= 0 ? 1 : this.streak + 1;
    } else {
      this.streak = this.streak >= 0 ? -1 : this.streak - 1;
    }
    const rsi = this.rsi.next(close);
    const streakRsi = this.streakRsi.next(this.streak);
    const rank = this.percentRank(this.roc.next(close));
    if (rsi === undefined || streakRsi === undefined || rank === undefined) {
      return undefined;
    }
    return (rsi + streakRsi + rank) / 3;
  }

  private percentRank(roc: number | undefined): number | undefined {
    if (roc === undefined) {
      return undefined;
    }
    this.rocs.push(roc);
    if (!this.rocs.full) {
      return undefined;
    }
    let count = 0;
    for (let offset = 1; offset <= this.rocLength; offset += 1) {
      const previous = this.rocs.at(offset);
      if (previous !== undefined && previous <= roc) {
        count += 1;
      }
    }
    return (100 * count) / this.rocLength;
  }
}
