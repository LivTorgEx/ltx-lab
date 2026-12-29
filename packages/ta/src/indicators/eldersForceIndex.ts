import type { CloseBar } from "../candle";
import { SeriesChange, SeriesEma } from "./rollingWindow";

/** Elder's force index: EMA(change(close) × volume, length). */
export class EldersForceIndex {
  private readonly change = new SeriesChange(1);
  private readonly ema: SeriesEma;

  constructor(length: number) {
    this.ema = new SeriesEma(length);
  }

  next(bar: CloseBar & { volume?: number }): number | undefined {
    const change = this.change.next(bar.close);
    return this.ema.next(
      change === undefined ? undefined : change * (bar.volume ?? 0)
    );
  }
}
