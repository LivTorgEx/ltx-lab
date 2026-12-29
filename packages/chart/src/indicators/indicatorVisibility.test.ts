import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  IndicatorCreate,
  IndicatorFilter,
  PaneOptions,
} from "klinecharts";

import { DEFAULT_INTERVAL_VISIBILITY } from "../drawings/drawingSettings";
import type {
  ChartSettingsIndicator,
  IntervalVisibility,
} from "../types/client/chart";
import {
  indicatorOperations,
  type IndicatorChart,
  type IndicatorView,
} from "./indicatorOperations";
import {
  chartVisibilityInterval,
  indicatorShown,
  indicatorVisibilityFilter,
  indicatorVisibleOnInterval,
  withIndicatorVisibility,
} from "./indicatorVisibility";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Drawn on 1 to 15 minutes and on days only. */
const MINUTES_AND_DAYS: IntervalVisibility = {
  ...DEFAULT_INTERVAL_VISIBILITY,
  minutes: { enabled: true, from: 1, to: 15 },
  hours: { ...DEFAULT_INTERVAL_VISIBILITY.hours, enabled: false },
  weeks: { ...DEFAULT_INTERVAL_VISIBILITY.weeks, enabled: false },
  months: { ...DEFAULT_INTERVAL_VISIBILITY.months, enabled: false },
};

const RSI: ChartSettingsIndicator = {
  id: "RSI_14",
  indicator: { name: "RSI", calcParams: [14] },
  isStack: true,
  visibility: MINUTES_AND_DAYS,
};

const EMA: ChartSettingsIndicator = {
  id: "EMA_25",
  indicator: { name: "EMA", calcParams: [25] },
  isStack: true,
};

/** The indicators and panes klinecharts keeps, without drawing. */
class FakeChart implements IndicatorChart {
  indicators: IndicatorView[] = [];

  createIndicator = (value: IndicatorCreate) => {
    const id = value.id ?? value.name;
    this.indicators.push({
      id,
      name: value.name,
      shortName: value.name,
      paneId: value.paneId ?? `${id}_pane`,
      yAxisId: "axis",
      visible: value.visible ?? true,
      zLevel: 0,
      calcParams: value.calcParams ?? [],
    });
    return id;
  };

  getIndicators = (filter: IndicatorFilter = {}) =>
    this.indicators.filter(
      (indicator) => filter.id === undefined || filter.id === indicator.id
    );

  overrideIndicator = (override: IndicatorCreate) => {
    this.getIndicators({ id: override.id }).forEach((indicator) => {
      if (override.visible !== undefined) {
        indicator.visible = override.visible;
      }
    });
    return true;
  };

  removeIndicator = () => false;

  getPaneOptions = (): PaneOptions[] => [];

  setPaneOptions = () => undefined;

  getDom = () => null;

  createYAxis = () => null;

  overrideYAxis = () => undefined;

  getYAxes = () => [];

  visible(id: string): boolean | undefined {
    return this.getIndicators({ id })[0]?.visible;
  }
}

function chartWith(items: readonly ChartSettingsIndicator[]) {
  const chart = new FakeChart();
  items.forEach((item) =>
    chart.createIndicator({ ...item.indicator, id: item.id, paneId: "pane" })
  );
  let stored = [...items];
  const operations = indicatorOperations({
    chart,
    store: {
      read: () => stored,
      write: (next) => {
        stored = [...next];
      },
    },
    push: () => undefined,
  });
  return { chart, operations };
}

test("per-interval visibility hides the indicator outside its rows and shows it again on a listed one", () => {
  const { chart, operations } = chartWith([RSI, EMA]);
  const onTimeframe = (timeframe: number | null) =>
    operations.applyVisibility(
      indicatorVisibilityFilter({ timeframe, indicatorsVisible: true })
    );

  onTimeframe(HOUR);
  assert.equal(chart.visible("RSI_14"), false);
  assert.equal(chart.visible("EMA_25"), true);

  onTimeframe(5 * MINUTE);
  assert.equal(chart.visible("RSI_14"), true);

  // 30 minutes is past the minutes row's 15.
  onTimeframe(30 * MINUTE);
  assert.equal(chart.visible("RSI_14"), false);

  onTimeframe(DAY);
  assert.equal(chart.visible("RSI_14"), true);

  // A chart without a timeframe in seconds draws every indicator.
  onTimeframe(HOUR);
  onTimeframe(null);
  assert.equal(chart.visible("RSI_14"), true);
});

test("Hide indicators and an indicator's own Hide win over its intervals", () => {
  const { chart, operations } = chartWith([RSI, EMA]);
  operations.applyVisibility(
    indicatorVisibilityFilter({
      timeframe: 5 * MINUTE,
      indicatorsVisible: false,
    })
  );
  assert.equal(chart.visible("RSI_14"), false);
  assert.equal(chart.visible("EMA_25"), false);

  const hidden = { ...RSI, indicator: { ...RSI.indicator, visible: false } };
  const state = { timeframe: 5 * MINUTE, indicatorsVisible: true };
  assert.equal(indicatorShown(hidden, state), false);
  assert.equal(indicatorShown(RSI, state), true);
  assert.equal(indicatorShown(RSI, { ...state, timeframe: HOUR }), false);
});

test("an indicator without Visibility is drawn on every interval", () => {
  [MINUTE, HOUR, DAY, 7 * DAY].forEach((seconds) => {
    assert.equal(
      indicatorVisibleOnInterval(EMA, chartVisibilityInterval(seconds)),
      true
    );
  });
  assert.equal(chartVisibilityInterval(0), null);
});

test("every interval is not stored; another Visibility is", () => {
  const all = withIndicatorVisibility(RSI, DEFAULT_INTERVAL_VISIBILITY);
  assert.equal("visibility" in all, false);
  assert.deepEqual(withIndicatorVisibility(EMA, MINUTES_AND_DAYS), {
    ...EMA,
    visibility: MINUTES_AND_DAYS,
  });
});
