// Kagi on the closes (source unverified): the line continues while the price
// extends it and reverses after a move of the reversal amount; it turns thick (yang) when it
// rises above the previous shoulder and thin (yin) when it falls below the previous waist
// (TradingView docs). One element per vertical line: open = where it starts, close = where it
// ends.

import type { KLineData } from "klinecharts";

import { addVolume, barVolume, type DerivedVolume } from "./boxSize";
import type { DerivedDraft } from "./derivedSeries";

export type KagiOptions = {
  /** Reversal amount in price units (`derivedSize`). */
  reversal: number;
};

/**
 * The lines of `bars` (ascending), oldest first. The first line starts at the first close
 * once the price moved the reversal amount (unverified); it is thick when it rises. A line's volume
 * is the volume of the bars it spans.
 */
export function kagiDrafts(
  bars: readonly KLineData[],
  { reversal }: KagiOptions
): DerivedDraft[] {
  const drafts: DerivedDraft[] = [];
  const first = bars[0];
  if (first === undefined || !(reversal > 0)) {
    return drafts;
  }
  const start = first.close;
  let pending: DerivedVolume = { volume: 0, buy: 0, sell: 0 };

  bars.forEach((bar, index) => {
    const volume = barVolume(bar);
    const price = bar.close;
    const line = drafts[drafts.length - 1];

    if (line === undefined) {
      pending = {
        volume: pending.volume + volume.volume,
        buy: pending.buy + volume.buy,
        sell: pending.sell + volume.sell,
      };
      if (Math.abs(price - start) >= reversal) {
        const next = kagiLine(index, start, price, price > start);
        addVolume(next, pending);
        drafts.push(next);
      }
      return;
    }

    const rising = line.close > line.open;
    if (rising ? price > line.close : price < line.close) {
      line.close = price;
      line.high = Math.max(line.open, price);
      line.low = Math.min(line.open, price);
      // The line two back ran the same way: its end is the shoulder or waist to pass.
      markSwitch(line, drafts[drafts.length - 3]);
      addVolume(line, volume);
      return;
    }
    const reversed = rising
      ? price <= line.close - reversal
      : price >= line.close + reversal;
    if (reversed) {
      const next = kagiLine(index, line.close, price, endsYang(line));
      markSwitch(next, drafts[drafts.length - 2]);
      addVolume(next, volume);
      drafts.push(next);
      return;
    }
    addVolume(line, volume);
  });
  return drafts;
}

function kagiLine(
  source: number,
  open: number,
  close: number,
  yang: boolean
): DerivedDraft {
  return {
    source,
    open,
    close,
    high: Math.max(open, close),
    low: Math.min(open, close),
    volume: 0,
    buy: 0,
    sell: 0,
    kagiYangStart: yang,
  };
}

/** Whether a line is thick (yang) where it ends. */
export function endsYang(
  line: Pick<DerivedDraft, "kagiYangStart" | "kagiSwitchPrice">
): boolean {
  const start = line.kagiYangStart === true;
  return line.kagiSwitchPrice === undefined ? start : !start;
}

/**
 * Marks where a line changes thickness: a rising thin line past the previous shoulder turns
 * thick, a falling thick line past the previous waist thin. `previous` is the line before
 * the one before, which ran the same way; a line switches once.
 */
function markSwitch(line: DerivedDraft, previous: DerivedDraft | undefined) {
  if (previous === undefined || line.kagiSwitchPrice !== undefined) {
    return;
  }
  const rising = line.close > line.open;
  const yang = line.kagiYangStart === true;
  if (
    rising
      ? !yang && line.close > previous.close
      : yang && line.close < previous.close
  ) {
    line.kagiSwitchPrice = previous.close;
  }
}
