import {
  AnchoredVwap,
  type AnchoredVwapBandsMode,
  type AnchoredVwapOutput,
} from "./anchoredVwap";
import { calendarPeriodStart } from "./calendarPeriods";

/**
 * The "Anchor period" options of VWAP built from the bars alone, in input
 * order (Earnings, Dividends and Splits need corporate-event data).
 */
export const VWAP_ANCHORS = [
  "Session",
  "Week",
  "Month",
  "Quarter",
  "Year",
  "Decade",
  "Century",
] as const;

export type VwapAnchor = (typeof VWAP_ANCHORS)[number];

export type VolumeWeightedAveragePriceOptions = {
  anchor: VwapAnchor;
  bandsMode: AnchoredVwapBandsMode;
  /** One band per multiplier, in this order. */
  multipliers: readonly number[];
};

/**
 * VWAP restarted at every anchor period (UTC; a session is a day, Decade
 * and Century start on a year divisible by 10 and 100), with bands.
 */
export class VolumeWeightedAveragePrice {
  private readonly options: VolumeWeightedAveragePriceOptions;
  private vwap: AnchoredVwap;
  private periodKey: number | undefined;

  constructor(options: VolumeWeightedAveragePriceOptions) {
    this.options = options;
    this.vwap = this.create();
  }

  next(
    timestamp: number,
    source: number,
    volume: number
  ): AnchoredVwapOutput | undefined {
    const key = this.periodKeyOf(timestamp);
    if (key !== this.periodKey) {
      this.periodKey = key;
      this.vwap = this.create();
    }
    return this.vwap.next(source, volume);
  }

  private create(): AnchoredVwap {
    return new AnchoredVwap({
      bandsMode: this.options.bandsMode,
      multipliers: this.options.multipliers,
    });
  }

  private periodKeyOf(timestamp: number): number {
    switch (this.options.anchor) {
      case "Session":
        return calendarPeriodStart(timestamp, "day");
      case "Week":
        return calendarPeriodStart(timestamp, "week");
      case "Month":
        return calendarPeriodStart(timestamp, "month");
      case "Quarter":
        return calendarPeriodStart(timestamp, "quarter");
      case "Year":
        return calendarPeriodStart(timestamp, "year");
      case "Decade":
        return Math.floor(new Date(timestamp).getUTCFullYear() / 10);
      case "Century":
        return Math.floor(new Date(timestamp).getUTCFullYear() / 100);
    }
  }
}
