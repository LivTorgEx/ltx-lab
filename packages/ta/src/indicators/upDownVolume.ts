import type { Candle } from "../candle";

export type UpDownVolumeBar = Pick<
  Candle,
  "open" | "close" | "volume" | "qty_buy" | "qty_sell"
>;

export type UpDownVolumeOutput = {
  /** Buy volume (≥ 0). */
  up: number;
  /** Sell volume as a negative number. */
  down: number;
  /** up + down: the net volume. */
  delta: number;
};

/**
 * Up/down volume of a bar (TradingView ta library
 * `requestUpAndDownVolume`). A bar with the taker split (`qty_buy` /
 * `qty_sell`) uses it: each trade is buy or sell volume by its taker side,
 * as the tick-level classification does. Any other bar is buy or sell
 * volume as a whole by `priceCalc`: close > open buys, close < open sells,
 * else close > previous close buys, close < previous close sells, else the
 * previous bar's side (the first bar starts as close >= open).
 */
export class UpDownVolume {
  private buying: boolean | undefined;
  private previousClose: number | undefined;

  next(bar: UpDownVolumeBar): UpDownVolumeOutput {
    const previousClose = this.previousClose;
    this.previousClose = bar.close;
    if (bar.qty_buy !== undefined && bar.qty_sell !== undefined) {
      const up = bar.qty_buy;
      const down = -bar.qty_sell;
      return { up, down, delta: up + down };
    }
    this.buying = this.side(bar, previousClose);
    const volume = bar.volume;
    return this.buying
      ? { up: volume, down: 0, delta: volume }
      : { up: 0, down: -volume, delta: -volume };
  }

  private side(
    bar: UpDownVolumeBar,
    previousClose: number | undefined
  ): boolean {
    if (bar.close > bar.open) {
      return true;
    }
    if (bar.close < bar.open) {
      return false;
    }
    if (previousClose !== undefined && bar.close > previousClose) {
      return true;
    }
    if (previousClose !== undefined && bar.close < previousClose) {
      return false;
    }
    return this.buying ?? bar.close >= bar.open;
  }
}
