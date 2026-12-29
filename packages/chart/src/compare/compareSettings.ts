import type {
  ChartCompareMode,
  ChartSettingsCompare,
} from "../types/client/chart";
import { jsonObject, type JsonValue } from "../types/client/json";
import { jsonChoice, jsonFlag } from "../utils/jsonFields";

/** Most compare symbols a chart keeps (one colour each from the library palette). */
export const MAX_CHART_COMPARES = 5;

export const CHART_COMPARE_MODES: readonly ChartCompareMode[] = [
  "same_percent",
  "new_scale",
  "new_pane",
];

type ComparePriceSource = NonNullable<ChartSettingsCompare["priceSource"]>;

const COMPARE_PRICE_SOURCES: readonly ComparePriceSource[] = [
  "open",
  "high",
  "low",
  "close",
];

/** What a compare item stored with its symbol key alone draws. */
const COMPARE_DEFAULTS: {
  mode: ChartCompareMode;
  visible: boolean;
  priceSource: ComparePriceSource;
} = { mode: "same_percent", visible: true, priceSource: "close" };

/** How `item` is drawn; an item stored before modes existed shares the percent scale. */
export function compareMode(item: ChartSettingsCompare): ChartCompareMode {
  return item.mode ?? COMPARE_DEFAULTS.mode;
}

/** Whether the legend eye of `item` is open. */
export function compareVisible(item: ChartSettingsCompare): boolean {
  return item.visible ?? COMPARE_DEFAULTS.visible;
}

/** The bar value `item` draws. */
export function comparePriceSource(
  item: ChartSettingsCompare
): ComparePriceSource {
  return item.priceSource ?? COMPARE_DEFAULTS.priceSource;
}

/**
 * Valid, distinct compare symbols in stored order, at most `MAX_CHART_COMPARES`. Every item
 * gets its mode, eye and price source: stored ones kept, missing or invalid ones defaulted.
 */
export function decodeCompare(
  value: JsonValue | undefined
): ChartSettingsCompare[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const compare: ChartSettingsCompare[] = [];
  for (const stored of value) {
    if (compare.length === MAX_CHART_COMPARES) {
      break;
    }
    const item = jsonObject(stored);
    const symbolKey = item?.["symbolKey"];
    if (
      typeof symbolKey === "string" &&
      symbolKey !== "" &&
      !compare.some((entry) => entry.symbolKey === symbolKey)
    ) {
      compare.push({
        symbolKey,
        mode: jsonChoice(
          CHART_COMPARE_MODES,
          item,
          "mode",
          COMPARE_DEFAULTS.mode
        ),
        visible: jsonFlag(item, "visible", COMPARE_DEFAULTS.visible),
        priceSource: jsonChoice(
          COMPARE_PRICE_SOURCES,
          item,
          "priceSource",
          COMPARE_DEFAULTS.priceSource
        ),
      });
    }
  }
  return compare;
}
