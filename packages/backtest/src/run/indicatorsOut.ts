/**
 * Indicators of a run result: every `ta.*` configuration the program reads,
 * once per timeframe. The chart draws each one as a normal chart indicator,
 * so the result carries the configuration only, no per-bar values.
 *
 * - Reads of the same indicator configuration and timeframe are one entry,
 *   in first-read order; outputs and `[k]` offsets add nothing.
 * - Not listed: `ta.candle` (the candles themselves), `ta.ntps` and reads
 *   whose indicator, parameters or output the catalog refuses (they fail in
 *   the program as well).
 * - `params` hold every catalog parameter: an omitted optional one gets its
 *   catalog default, so the entry does not depend on how the call was written.
 */
import {
  createIndicatorConfig,
  indicatorConfigKey,
  validateIndicatorOutput,
} from "@ltx-lab/engine";
import type { IndicatorDefinition, TaDependency } from "@ltx-lab/engine";
import type { BacktestIndicator } from "../result";

/** A timeframe in seconds as a short label: `45s`, `5m`, `4h`, `1d`. */
export function timeframeLabel(seconds: number): string {
  if (seconds % 86_400 === 0) {
    return `${seconds / 86_400}d`;
  }
  if (seconds % 3_600 === 0) {
    return `${seconds / 3_600}h`;
  }
  if (seconds % 60 === 0) {
    return `${seconds / 60}m`;
  }
  return `${seconds}s`;
}

/** The written parameters plus the defaults of omitted optional ones. */
function catalogParams(
  definition: IndicatorDefinition,
  written: readonly number[]
): number[] {
  const params: number[] = [];
  definition.parameters.forEach((parameter, index) => {
    const value = written[index] ?? parameter.defaultValue;
    if (value !== undefined) {
      params.push(value);
    }
  });
  return params;
}

/** The indicators of the result, in first-read order. */
export function resultIndicators(
  dependencies: readonly TaDependency[]
): BacktestIndicator[] {
  const indicators = new Map<string, BacktestIndicator>();
  for (const dependency of dependencies) {
    const created = createIndicatorConfig(
      dependency.indicator,
      dependency.parameters
    );
    if (!created.ok) {
      continue;
    }
    const name = created.config.name;
    if (name === "candle") {
      continue;
    }
    if (!validateIndicatorOutput(name, dependency.output).ok) {
      continue;
    }
    const configKey = indicatorConfigKey(created.config);
    const key = `${configKey}@${dependency.timeframe}`;
    if (indicators.has(key)) {
      continue;
    }
    indicators.set(key, {
      name,
      params: catalogParams(created.definition, created.config.parameters),
      timeframe: dependency.timeframe,
      pane: created.definition.pane,
      title: `${configKey} ${timeframeLabel(dependency.timeframe)}`,
    });
  }
  return [...indicators.values()];
}
