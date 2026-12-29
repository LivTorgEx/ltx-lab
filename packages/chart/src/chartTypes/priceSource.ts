import { priceSourceValue as sourceValue } from "@ltx-lab/ta";

import {
  CHART_PRICE_SOURCES,
  type ChartPriceSource,
} from "../types/client/chart";

/** The prices of a bar a price source reads. */
export type PriceSourceBar = {
  open: number;
  high: number;
  low: number;
  close: number;
};

/** The sources that are a field of the bar itself; the others are averages of the fields. */
export type BarPriceSource = "open" | "high" | "low" | "close";

/** Name of each price source in the Settings → Symbol "Price source" list (unverified). */
export const PRICE_SOURCE_LABELS: Readonly<Record<ChartPriceSource, string>> = {
  open: "Open",
  high: "High",
  low: "Low",
  close: "Close",
  hl2: "(H + L)/2",
  hlc3: "(H + L + C)/3",
  ohlc4: "(O + H + L + C)/4",
  hlcc4: "(H + L + C + C)/4",
};

/** Whether `source` is a field of the bar (the native line and area can follow it). */
export function isBarPriceSource(
  source: ChartPriceSource
): source is BarPriceSource {
  switch (source) {
    case "open":
    case "high":
    case "low":
    case "close":
      return true;
    case "hl2":
    case "hlc3":
    case "ohlc4":
    case "hlcc4":
      return false;
  }
}

/**
 * The value of `bar` for `source` (the indicators' "Source" rule of `@ltx-lab/ta`). The
 * averages are computed from the bar's prices on every call, so no loader adds them to the
 * bars.
 */
export function priceSourceValue(
  bar: PriceSourceBar,
  source: ChartPriceSource
): number {
  return sourceValue(bar, source);
}

/** The price sources in the order the "Price source" list shows them. */
export const PRICE_SOURCE_OPTIONS: readonly {
  value: ChartPriceSource;
  label: string;
}[] = CHART_PRICE_SOURCES.map((value) => ({
  value,
  label: PRICE_SOURCE_LABELS[value],
}));
