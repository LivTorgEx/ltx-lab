import type { HighBar, LowBar } from "../candle";
import { SeriesEma, WindowSum } from "./rollingWindow";

/** EMA length of the high − low span (fixed at 9). */
const SPAN_EMA_LENGTH = 9;

/** Mass index: sum over `length` bars of EMA9(span) / EMA9(EMA9(span)). */
export class MassIndex {
  private readonly single = new SeriesEma(SPAN_EMA_LENGTH);
  private readonly double = new SeriesEma(SPAN_EMA_LENGTH);
  private readonly sum: WindowSum;

  constructor(length: number) {
    this.sum = new WindowSum(length);
  }

  next(bar: HighBar & LowBar): number | undefined {
    const single = this.single.next(bar.high - bar.low);
    const double = this.double.next(single);
    return this.sum.next(
      single === undefined || double === undefined || double === 0
        ? undefined
        : single / double
    );
  }
}
