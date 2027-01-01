import { AverageTrueRange, ZigZag, type ZigZagPoint } from "@ltx-lab/ta";

import type { ChartAgentBar } from "./chartCommandTypes";

/** A bar the studies read: its open time, high, low and close; a forecast candle is marked. */
export type ChartStudyBar = Pick<
  ChartAgentBar,
  "time" | "high" | "low" | "close"
> & {
  forecast?: boolean;
};

// TODO(decision 79): remove the default ZigZag swings.
/**
 * The studies to compute over the bars: the ATR of 14 bars, and the default swings (a ZigZag)
 * with its deviation (`threshold`, percent) and `depth` (bars).
 */
export type ChartStudiesRequest = {
  atr14?: boolean;
  swings?: { threshold?: number; depth?: number };
};

/** A swing high or low; the newest one is not confirmed: the next bars may still move it. */
export type ChartSwing = {
  /** Open time of the swing's bar, ISO-8601. */
  time: string;
  price: number;
  kind: "high" | "low";
  confirmed: boolean;
};

/** What `chartStudies` computed. */
export type ChartStudies = {
  /** The ATR (14) at the newest real bar; `null` when it was not asked or no real bar is given. */
  atr14: number | null;
  /** The swings, oldest first; none when they were not asked. */
  swings: readonly ChartSwing[];
};

/** The ATR's length. */
const ATR_LENGTH = 14;
/** The default swings' settings (the chart's `ZigZagLine` defaults): 1.5 % deviation, depth 10. */
const SWING_THRESHOLD = 1.5;
const SWING_DEPTH = 10;

function lastAtr(bars: readonly ChartStudyBar[]): number | null {
  const atr = new AverageTrueRange(ATR_LENGTH);
  let value: number | null = null;
  for (const bar of bars) {
    value = atr.next(bar);
  }
  return value;
}

function swingsOf(
  bars: readonly ChartStudyBar[],
  threshold: number,
  depth: number
): ChartSwing[] {
  const zigZag = new ZigZag(threshold, depth);
  for (const bar of bars) {
    zigZag.next(bar);
  }
  const swing = (point: ZigZagPoint, confirmed: boolean): ChartSwing[] => {
    const bar = bars[point.index];
    return bar === undefined
      ? []
      : [
          {
            time: bar.time,
            price: point.price,
            kind: point.isHigh ? "high" : "low",
            confirmed,
          },
        ];
  };
  const { lastPoint } = zigZag;
  return [
    ...zigZag.getPoints().flatMap((point) => swing(point, true)),
    ...(lastPoint === undefined ? [] : swing(lastPoint, false)),
  ];
}

/**
 * The studies over the real bars of `bars` (a Simulation's forecast candles are left out), as
 * the chart's ATR and ZigZag indicators compute them. For both apps' assistants: the chart's
 * own bars and bars of another interval alike.
 */
export function chartStudies(
  bars: readonly ChartStudyBar[],
  request: ChartStudiesRequest
): ChartStudies {
  const real = bars.filter((bar) => bar.forecast !== true);
  return {
    atr14: request.atr14 === true ? lastAtr(real) : null,
    swings:
      request.swings === undefined
        ? []
        : swingsOf(
            real,
            request.swings.threshold ?? SWING_THRESHOLD,
            request.swings.depth ?? SWING_DEPTH
          ),
  };
}
