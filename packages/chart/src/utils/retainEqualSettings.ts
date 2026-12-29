import type { ChartSettings } from "../types/client/chart";

/**
 * `next` (settings reloaded from storage) with every top-level field whose stored content
 * equals the one in `previous` kept as `previous`'s value, so readers of an unchanged field get
 * the same object. Settings are JSON data, so equal JSON is equal content. Returns `previous`
 * itself when nothing differs.
 */
export function retainEqualSettings(
  previous: ChartSettings,
  next: ChartSettings
): ChartSettings {
  let changed = false;
  const keep = <K extends keyof ChartSettings>(key: K): ChartSettings[K] => {
    const before = previous[key];
    const after = next[key];
    if (before === after || JSON.stringify(before) === JSON.stringify(after)) {
      return before;
    }
    changed = true;
    return after;
  };
  const retained: ChartSettings = {
    schemaVersion: keep("schemaVersion"),
    timeframe: keep("timeframe"),
    favoriteTimeframes: keep("favoriteTimeframes"),
    customTimeframes: keep("customTimeframes"),
    hiddenTimeframes: keep("hiddenTimeframes"),
    indicators: keep("indicators"),
    klinechart: keep("klinechart"),
    orderBook: keep("orderBook"),
    orderHistory: keep("orderHistory"),
    position: keep("position"),
    chartType: keep("chartType"),
    chartStyles: keep("chartStyles"),
    favoriteChartTypes: keep("favoriteChartTypes"),
    priceScale: keep("priceScale"),
    scale: keep("scale"),
    timeScale: keep("timeScale"),
    statusLine: keep("statusLine"),
    symbol: keep("symbol"),
    canvas: keep("canvas"),
    display: keep("display"),
    alerts: keep("alerts"),
    replay: keep("replay"),
    compare: keep("compare"),
    drawings: keep("drawings"),
  };
  return changed ? retained : previous;
}
