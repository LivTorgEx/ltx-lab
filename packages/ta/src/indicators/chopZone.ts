import type { PriceBar } from "../candle";
import { RollingWindow, SeriesEma } from "./rollingWindow";

/** Bars of the high / low range of the span (fixed at 30). */
const RANGE_BARS = 30;
/** EMA length of the close (fixed at 34). */
const EMA_LENGTH = 34;

/**
 * The nine colour zones of Chop zone, from the steepest rise to the
 * steepest fall, with the EMA angle bounds TradingView uses.
 */
export const CHOP_ZONES = [
  "turquoise",
  "darkGreen",
  "paleGreen",
  "lime",
  "yellow",
  "lightOrange",
  "orange",
  "red",
  "darkRed",
] as const;

export type ChopZoneColor = (typeof CHOP_ZONES)[number];

/** The zone of an EMA angle in degrees. */
export function chopZoneOf(angle: number): ChopZoneColor {
  if (angle >= 5) return "turquoise";
  if (angle >= 3.57) return "darkGreen";
  if (angle >= 2.14) return "paleGreen";
  if (angle >= 0.71) return "lime";
  if (angle <= -5) return "darkRed";
  if (angle <= -3.57) return "red";
  if (angle <= -2.14) return "orange";
  if (angle <= -0.71) return "lightOrange";
  return "yellow";
}

export type ChopZoneOutput = {
  /** Rounded angle of the EMA34 slope in degrees. */
  angle: number | undefined;
  zone: ChopZoneColor | undefined;
};

/**
 * Chop zone: the angle of the one-bar EMA34 slope, scaled by
 * span = 25 / (highest − lowest of 30 bars) × lowest and divided by hlc3,
 * as round(180 × acos(1 / √(1 + y²)) / π), negative when the EMA rose.
 */
export class ChopZone {
  private readonly highs = new RollingWindow(RANGE_BARS);
  private readonly lows = new RollingWindow(RANGE_BARS);
  private readonly ema = new SeriesEma(EMA_LENGTH);
  private previousEma: number | undefined;

  next(bar: PriceBar): ChopZoneOutput {
    this.highs.push(bar.high);
    this.lows.push(bar.low);
    const ema = this.ema.next(bar.close);
    const previous = this.previousEma;
    this.previousEma = ema;
    const highest = this.highs.highest();
    const lowest = this.lows.lowest();
    if (
      previous === undefined ||
      ema === undefined ||
      highest === undefined ||
      lowest === undefined ||
      highest === lowest
    ) {
      return { angle: undefined, zone: undefined };
    }
    const span = (25 / (highest - lowest)) * lowest;
    const hlc3 = (bar.high + bar.low + bar.close) / 3;
    const y = ((previous - ema) / hlc3) * span;
    const magnitude = Math.round(
      (180 * Math.acos(1 / Math.sqrt(1 + y * y))) / Math.PI
    );
    const angle = y > 0 ? -magnitude : magnitude;
    return { angle, zone: chopZoneOf(angle) };
  }
}
