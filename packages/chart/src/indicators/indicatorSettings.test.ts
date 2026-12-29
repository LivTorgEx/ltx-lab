import assert from "node:assert/strict";
import { test } from "node:test";
import {
  utils,
  type DeepPartial,
  type IndicatorCreate,
  type IndicatorFigure,
  type IndicatorFilter,
  type IndicatorPolygonStyle,
  type IndicatorStyle,
  type PaneOptions,
  type SmoothLineStyle,
  type YAxisOverride,
} from "klinecharts";

import { paletteColor } from "../display/chartColor";
import type { DrawingStorageArea } from "../drawings/browserDrawingStorage";
import { DEFAULT_INTERVAL_VISIBILITY } from "../drawings/drawingSettings";
import { withFieldValue } from "../drawings/settings/fieldTypes";
import {
  emptyIndicatorLibrary,
  indicatorDefaultsOf,
  loadIndicatorLibrary,
  saveIndicatorLibrary,
  withIndicatorDefaults,
  withSavedIndicatorDefaults,
} from "../settings/indicatorLibraryStorage";
import type {
  ChartSettingsIndicator,
  IntervalVisibility,
} from "../types/client/chart";
import type { UndoEntry } from "../undo/undoStack";
import {
  CANDLE_PANE_ID,
  indicatorOperations,
  type IndicatorChart,
} from "./indicatorOperations";
import {
  cssChartColor,
  figureDefaultStyle,
  indicatorDefaultsOfDraft,
  indicatorSettingsDraft,
  indicatorSettingsDraftOfDefaults,
  indicatorSettingsSession,
  indicatorStyleOf,
  indicatorStyleOfValues,
  indicatorStyleValues,
  type IndicatorSettingsChart,
  type IndicatorSettingsDraft,
} from "./indicatorSettings";
import { indicatorVisibilityFilter } from "./indicatorVisibility";

const TRANSPARENT = "rgba(0, 0, 0, 0)";
const HOUR = 3600;

/** klinecharts' dark indicator lines and bars. */
const CHART_LINES: SmoothLineStyle[] = [
  "#FF9600",
  "#935EBD",
  "#1677FF",
  "#E11D74",
  "#01C5C4",
].map((color) => ({
  style: "solid",
  smooth: false,
  size: 1,
  dashedValue: [2, 2],
  color,
}));

const CHART_BARS: IndicatorPolygonStyle[] = [
  {
    style: "fill",
    borderStyle: "solid",
    borderSize: 1,
    borderDashedValue: [2, 2],
    upColor: "rgba(45, 192, 142, .7)",
    downColor: "rgba(249, 40, 85, .7)",
    noChangeColor: "#888888",
  },
];

type FakeTemplate = {
  calcParams: number[];
  figures: (calcParams: readonly number[]) => IndicatorFigure[];
  styles: DeepPartial<IndicatorStyle> | null;
};

const TEMPLATES: ReadonlyMap<string, FakeTemplate> = new Map<
  string,
  FakeTemplate
>([
  [
    "MA",
    {
      calcParams: [5, 10, 30, 60],
      figures: (calcParams) =>
        calcParams.map((param, index) => ({
          key: `ma${index + 1}`,
          title: `MA${param}: `,
          type: "line",
        })),
      styles: null,
    },
  ],
  [
    "MACD",
    {
      calcParams: [12, 26, 9],
      figures: () => [
        { key: "dif", title: "DIF: ", type: "line" },
        { key: "dea", title: "DEA: ", type: "line" },
        { key: "macd", title: "MACD: ", type: "bar" },
      ],
      styles: null,
    },
  ],
  [
    "CROSS",
    {
      calcParams: [9, 26],
      figures: () => [
        { key: "fast", title: "Fast: ", type: "line" },
        { key: "slow", title: "Slow: ", type: "line" },
      ],
      styles: { lines: [{ color: "#2962ff", size: 2 }] },
    },
  ],
]);

type FakeIndicator = {
  id: string;
  name: string;
  shortName: string;
  paneId: string;
  yAxisId: string;
  visible: boolean;
  zLevel: number;
  calcParams: number[];
  figures: IndicatorFigure[];
  styles: DeepPartial<IndicatorStyle> | null;
};

function numbers(values: IndicatorCreate["calcParams"]): number[] | null {
  if (values === undefined) {
    return null;
  }
  return values.filter((value): value is number => typeof value === "number");
}

function pane(id: string, order: number): PaneOptions {
  return {
    id,
    height: 100,
    minHeight: 30,
    dragEnabled: true,
    order,
    state: "normal",
  };
}

/**
 * klinecharts' indicator bookkeeping without drawing: templates, panes, `override` merging
 * styles as klinecharts does (`utils.merge`, which never removes a key), and the styles each
 * figure is drawn with (`prepareIndicatorFigures`).
 */
class FakeChart implements IndicatorChart, IndicatorSettingsChart {
  indicators: FakeIndicator[] = [];
  panes: PaneOptions[] = [pane(CANDLE_PANE_ID, 0)];
  created = 0;
  redraws = 0;
  private next = 0;

  createIndicator = (value: IndicatorCreate) => {
    const template = TEMPLATES.get(value.name);
    if (template === undefined) {
      return null;
    }
    this.created += 1;
    this.next += 1;
    const id = value.id ?? `${value.name}_${this.next}`;
    const paneId = value.paneId ?? `pane_${this.next}`;
    if (!this.panes.some((pane) => pane.id === paneId)) {
      this.panes.push(pane(paneId, this.next));
    }
    const calcParams = numbers(value.calcParams) ?? [...template.calcParams];
    const indicator: FakeIndicator = {
      id,
      name: value.name,
      shortName: value.name,
      paneId,
      yAxisId: `${paneId}_axis`,
      visible: value.visible ?? true,
      zLevel: 0,
      calcParams,
      figures: template.figures(calcParams),
      styles: template.styles === null ? null : utils.clone(template.styles),
    };
    if (value.styles !== undefined && value.styles !== null) {
      indicator.styles ??= {};
      utils.merge(indicator.styles, value.styles);
    }
    this.indicators.push(indicator);
    return id;
  };

  getIndicators = (filter: IndicatorFilter = {}) =>
    this.indicators.filter(
      (indicator) =>
        (filter.id === undefined || filter.id === indicator.id) &&
        (filter.name === undefined || filter.name === indicator.name)
    );

  overrideIndicator = (override: IndicatorCreate) => {
    const targets = this.getIndicators({ id: override.id });
    targets.forEach((indicator) => {
      const calcParams = numbers(override.calcParams);
      if (calcParams !== null) {
        indicator.calcParams = calcParams;
        const template = TEMPLATES.get(indicator.name);
        if (template !== undefined) {
          indicator.figures = template.figures(calcParams);
        }
      }
      if (override.styles !== undefined && override.styles !== null) {
        indicator.styles ??= {};
        utils.merge(indicator.styles, override.styles);
      }
      if (override.visible !== undefined) {
        indicator.visible = override.visible;
      }
    });
    return targets.length > 0;
  };

  removeIndicator = (filter: IndicatorFilter = {}) => {
    const before = this.indicators.length;
    this.indicators = this.indicators.filter(
      (indicator) => filter.id !== undefined && indicator.id !== filter.id
    );
    return this.indicators.length < before;
  };

  getPaneOptions = (id?: string) => {
    const panes = this.panes.map((pane) => ({ ...pane }));
    return id === undefined
      ? panes
      : (panes.find((pane) => pane.id === id) ?? null);
  };

  setPaneOptions = () => undefined;

  createYAxis = (yAxis: YAxisOverride) => yAxis.id ?? null;

  overrideYAxis = () => undefined;

  getYAxes = () => [];

  getStyles = () => ({
    indicator: { lines: CHART_LINES, bars: CHART_BARS, circles: CHART_BARS },
  });

  getDom = () => null;

  resize = () => {
    this.redraws += 1;
  };

  private indicator(id: string): FakeIndicator {
    const indicator = this.getIndicators({ id })[0];
    assert.ok(indicator !== undefined, `no indicator ${id}`);
    return indicator;
  }

  /** The style line `index` of `id` is drawn with (the line figures take the lines in turn). */
  line(id: string, index: number) {
    const own = this.indicator(id).styles?.lines;
    const lines = own === undefined ? CHART_LINES : own;
    const line = lines[index % lines.length];
    return {
      color: line?.color,
      size: line?.size,
      style: line?.style,
      dashedValue: line?.dashedValue,
    };
  }

  /** The style bar `index` of `id` is drawn with. */
  bar(id: string, index: number) {
    const own = this.indicator(id).styles?.bars;
    const bars = own === undefined ? CHART_BARS : own;
    const bar = bars[index % bars.length];
    return {
      style: bar?.style,
      borderSize: bar?.borderSize,
      upColor: bar?.upColor,
      downColor: bar?.downColor,
      noChangeColor: bar?.noChangeColor,
    };
  }

  calcParams(id: string): number[] {
    return this.indicator(id).calcParams;
  }

  visible(id: string): boolean {
    return this.indicator(id).visible;
  }
}

const MA: ChartSettingsIndicator = {
  id: "MA_5_10",
  indicator: { name: "MA", calcParams: [5, 10] },
  isStack: true,
  paneOptions: { id: CANDLE_PANE_ID },
};

const MACD: ChartSettingsIndicator = {
  id: "MACD_12_26_9",
  indicator: { name: "MACD", calcParams: [12, 26, 9] },
  isStack: true,
  paneOptions: { id: "macd_pane" },
};

/** Drawn on minutes only. */
const MINUTES_ONLY: IntervalVisibility = {
  ...DEFAULT_INTERVAL_VISIBILITY,
  hours: { ...DEFAULT_INTERVAL_VISIBILITY.hours, enabled: false },
  days: { ...DEFAULT_INTERVAL_VISIBILITY.days, enabled: false },
  weeks: { ...DEFAULT_INTERVAL_VISIBILITY.weeks, enabled: false },
  months: { ...DEFAULT_INTERVAL_VISIBILITY.months, enabled: false },
};

/** A chart with `items` on it and in its store, and the dialog's operations on them. */
function setup(items: readonly ChartSettingsIndicator[]) {
  const chart = new FakeChart();
  items.forEach((item) =>
    chart.createIndicator({
      ...item.indicator,
      id: item.id,
      paneId: item.paneOptions?.id ?? CANDLE_PANE_ID,
    })
  );
  let stored = [...items];
  const undo: UndoEntry[] = [];
  const operations = indicatorOperations({
    chart,
    store: {
      read: () => stored,
      write: (next) => {
        stored = [...next];
      },
    },
    push: (entry) => undo.push(entry),
    styleOf: indicatorStyleOf(chart),
  });
  const storedItem = (id: string) => stored.find((item) => item.id === id);
  return { chart, operations, undo, storedItem };
}

function openSession(
  setupResult: ReturnType<typeof setup>,
  item: ChartSettingsIndicator,
  timeframe: number | null = null
) {
  return indicatorSettingsSession({
    chart: setupResult.chart,
    item,
    operations: setupResult.operations,
    label: `Change ${item.indicator.name} settings`,
    shown: indicatorVisibilityFilter({ timeframe, indicatorsVisible: true }),
  });
}

/** The draft with the first line red and 3 px wide and the second line hidden. */
function styledDraft(
  session: ReturnType<typeof openSession>,
  draft: IndicatorSettingsDraft
): IndicatorSettingsDraft {
  const figures = session.figures(draft);
  let values = indicatorStyleValues(figures, draft.style);
  values = withFieldValue(
    values,
    ["ma1", "stroke", "color"],
    paletteColor("#ff0000")
  );
  values = withFieldValue(values, ["ma1", "stroke", "width"], 3);
  values = withFieldValue(values, ["ma2", "visible"], false);
  return {
    ...draft,
    style: indicatorStyleOfValues(figures, values, draft.style),
  };
}

const MA_DEFAULT_LINES = [
  { color: "#FF9600", size: 1, style: "solid", dashedValue: [2, 2] },
  { color: "#935EBD", size: 1, style: "solid", dashedValue: [2, 2] },
];

test("the Style tab lists the figures with their template styles", () => {
  const context = setup([MA, MACD]);
  const figures = openSession(context, MACD).figures(
    indicatorSettingsDraft(MACD)
  );
  assert.deepEqual(
    figures.map(({ type, key, label }) => [type, key, label]),
    [
      ["line", "dif", "DIF"],
      ["line", "dea", "DEA"],
      ["bar", "macd", "MACD"],
    ]
  );
  assert.deepEqual(figures.map(figureDefaultStyle), [
    {
      color: paletteColor("#ff9600"),
      width: 1,
      lineStyle: "solid",
      visible: true,
    },
    {
      color: paletteColor("#935ebd"),
      width: 1,
      lineStyle: "solid",
      visible: true,
    },
    {
      color: paletteColor("#888888"),
      width: 1,
      lineStyle: "solid",
      visible: true,
    },
  ]);

  // A template's own line style is its figures' default.
  const cross: ChartSettingsIndicator = {
    id: "CROSS_9_26",
    indicator: { name: "CROSS", calcParams: [9, 26] },
    isStack: true,
  };
  const [fast] = openSession(setup([cross]), cross).figures(
    indicatorSettingsDraft(cross)
  );
  assert.ok(fast !== undefined);
  assert.deepEqual(figureDefaultStyle(fast), {
    color: paletteColor("#2962ff"),
    width: 2,
    lineStyle: "solid",
    visible: true,
  });
});

test("a preview draws the edited style at once and Cancel restores the previewed style", () => {
  const context = setup([MA]);
  const { chart, undo, storedItem } = context;
  const session = openSession(context, MA);
  const draft = styledDraft(session, indicatorSettingsDraft(MA));
  assert.deepEqual(Object.keys(draft.style), ["ma1", "ma2"]);

  session.preview({ ...draft, calcParams: [7, 10] });
  assert.ok(chart.redraws > 0);
  assert.deepEqual(chart.line(MA.id, 0), {
    color: "#ff0000",
    size: 3,
    style: "solid",
    dashedValue: [2, 2],
  });
  assert.equal(chart.line(MA.id, 1).color, TRANSPARENT);
  assert.deepEqual(chart.calcParams(MA.id), [7, 10]);

  session.cancel();
  assert.deepEqual(
    [chart.line(MA.id, 0), chart.line(MA.id, 1)],
    MA_DEFAULT_LINES
  );
  assert.deepEqual(chart.calcParams(MA.id), [5, 10]);
  assert.deepEqual(storedItem(MA.id), MA);
  assert.equal(undo.length, 0);
});

test("a bar takes the picked colour for every state and a hidden bar draws nothing", () => {
  const context = setup([MACD]);
  const { chart } = context;
  const session = openSession(context, MACD);
  const draft = indicatorSettingsDraft(MACD);
  const figures = session.figures(draft);
  const values = withFieldValue(
    indicatorStyleValues(figures, draft.style),
    ["macd", "color"],
    paletteColor("#00ff00", 0.5)
  );
  const colored = indicatorStyleOfValues(figures, values, draft.style);
  session.preview({ ...draft, style: colored });
  assert.deepEqual(chart.bar(MACD.id, 0), {
    style: "fill",
    borderSize: 1,
    upColor: "rgba(0, 255, 0, 0.5)",
    downColor: "rgba(0, 255, 0, 0.5)",
    noChangeColor: "rgba(0, 255, 0, 0.5)",
  });

  const hidden = indicatorStyleOfValues(
    figures,
    withFieldValue(values, ["macd", "visible"], false),
    draft.style
  );
  session.preview({ ...draft, style: hidden });
  assert.deepEqual(chart.bar(MACD.id, 0), {
    style: "stroke",
    borderSize: 0,
    upColor: TRANSPARENT,
    downColor: TRANSPARENT,
    noChangeColor: TRANSPARENT,
  });

  session.cancel();
  assert.deepEqual(chart.bar(MACD.id, 0), {
    style: "fill",
    borderSize: 1,
    upColor: "rgba(45, 192, 142, .7)",
    downColor: "rgba(249, 40, 85, .7)",
    noChangeColor: "#888888",
  });
});

test("Ok is one undo entry", () => {
  const context = setup([MA]);
  const { chart, undo, storedItem } = context;
  const session = openSession(context, MA);
  const draft = { ...styledDraft(session, indicatorSettingsDraft(MA)) };
  const edited = { ...draft, calcParams: [7, 10] };
  session.preview(edited);

  assert.equal(session.commit(edited), true);
  assert.equal(undo.length, 1);
  assert.equal(undo[0]?.label, "Change MA settings");
  assert.deepEqual(storedItem(MA.id)?.indicator.calcParams, [7, 10]);
  assert.deepEqual(Object.keys(storedItem(MA.id)?.style ?? {}), ["ma1", "ma2"]);
  assert.equal(chart.line(MA.id, 0).color, "#ff0000");

  undo[0]?.undo();
  assert.deepEqual(storedItem(MA.id), MA);
  assert.deepEqual(chart.calcParams(MA.id), [5, 10]);
  assert.deepEqual(
    [chart.line(MA.id, 0), chart.line(MA.id, 1)],
    MA_DEFAULT_LINES
  );

  undo[0]?.redo();
  assert.deepEqual(storedItem(MA.id)?.indicator.calcParams, [7, 10]);
  assert.equal(chart.line(MA.id, 0).color, "#ff0000");
  assert.equal(chart.line(MA.id, 1).color, TRANSPARENT);
  assert.equal(undo.length, 1);
});

test("Ok without a change stores nothing and pushes no undo entry", () => {
  const context = setup([MA]);
  const session = openSession(context, MA);
  const draft = indicatorSettingsDraft(MA);
  session.preview(draft);
  assert.equal(session.commit(draft), false);
  assert.equal(context.undo.length, 0);
  assert.deepEqual(context.storedItem(MA.id), MA);

  // An indicator stored without calc params shows its template's and Ok keeps it as it was.
  const plain: ChartSettingsIndicator = {
    id: "MACD",
    indicator: { name: "MACD" },
    isStack: true,
  };
  const other = setup([plain]);
  const plainSession = openSession(other, plain);
  const plainDraft = indicatorSettingsDraft(
    plain,
    other.chart.calcParams("MACD")
  );
  assert.deepEqual(plainDraft.calcParams, [12, 26, 9]);
  assert.equal(plainSession.commit(plainDraft), false);
  assert.equal(other.undo.length, 0);
  assert.equal(
    plainSession.commit({ ...plainDraft, calcParams: [8, 26, 9] }),
    true
  );
  assert.deepEqual(other.storedItem("MACD")?.indicator.calcParams, [8, 26, 9]);
  assert.equal(other.undo.length, 1);
});

test("the Visibility preview hides the indicator on an interval it leaves out", () => {
  const context = setup([MA]);
  const { chart, storedItem } = context;
  const session = openSession(context, MA, HOUR);
  const draft = { ...indicatorSettingsDraft(MA), visibility: MINUTES_ONLY };
  session.preview(draft);
  assert.equal(chart.visible(MA.id), false);
  session.cancel();
  assert.equal(chart.visible(MA.id), true);

  session.preview(draft);
  assert.equal(session.commit(draft), true);
  assert.deepEqual(storedItem(MA.id)?.visibility, MINUTES_ONLY);
  assert.equal(chart.visible(MA.id), false);
});

/** Browser storage in memory. */
function memoryArea(): DrawingStorageArea {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

test("Reset settings restores the saved defaults, and Save as default makes the next new instance use them", () => {
  const context = setup([MA]);
  const { chart, operations, storedItem } = context;
  const session = openSession(context, MA);
  const saved: IndicatorSettingsDraft = {
    ...styledDraft(session, indicatorSettingsDraft(MA)),
    calcParams: [9, 21],
    visibility: MINUTES_ONLY,
  };

  // Save as default, through the browser storage every chart reads.
  const area = memoryArea();
  saveIndicatorLibrary(
    area,
    withIndicatorDefaults(
      emptyIndicatorLibrary(),
      "MA",
      indicatorDefaultsOfDraft(saved)
    ),
    null,
    { notify: () => undefined }
  );
  const library = loadIndicatorLibrary(area);

  // Reset settings after other edits: the saved defaults.
  session.preview({ ...indicatorSettingsDraft(MA), calcParams: [3, 4] });
  const reset = indicatorSettingsDraftOfDefaults(
    indicatorDefaultsOf(library, "MA"),
    [5, 10, 30, 60]
  );
  assert.deepEqual(reset, saved);
  session.preview(reset);
  assert.deepEqual(chart.calcParams(MA.id), [9, 21]);
  assert.equal(chart.line(MA.id, 0).color, "#ff0000");
  session.cancel();

  // Without saved defaults Reset settings gives the template's own.
  assert.deepEqual(
    indicatorSettingsDraftOfDefaults(
      indicatorDefaultsOf(library, "MACD"),
      [12, 26, 9]
    ),
    {
      calcParams: [12, 26, 9],
      style: {},
      visibility: DEFAULT_INTERVAL_VISIBILITY,
    }
  );

  // The next new MA starts with the saved defaults and is drawn with them.
  const id = operations.create(
    withSavedIndicatorDefaults(library, {
      indicator: { name: "MA" },
      placement: { kind: "new" },
    })
  );
  assert.ok(id !== null);
  const created = storedItem(id);
  assert.deepEqual(created?.indicator.calcParams, [9, 21]);
  assert.deepEqual(created?.style, saved.style);
  assert.deepEqual(created?.visibility, MINUTES_ONLY);
  assert.deepEqual(chart.calcParams(id), [9, 21]);
  assert.deepEqual(chart.line(id, 0), {
    color: "#ff0000",
    size: 3,
    style: "solid",
    dashedValue: [2, 2],
  });
  assert.equal(chart.line(id, 1).color, TRANSPARENT);

  // A template without saved defaults starts with its own.
  const macd = operations.create(
    withSavedIndicatorDefaults(library, {
      indicator: { name: "MACD" },
      placement: { kind: "new" },
    })
  );
  assert.ok(macd !== null);
  assert.equal(storedItem(macd)?.style, undefined);
  assert.equal(storedItem(macd)?.visibility, undefined);
});

test("styleOf leaves an indicator without Style values and unread figures to its template", () => {
  const chart = new FakeChart();
  const styleOf = indicatorStyleOf(chart);
  const plain: ChartSettingsIndicator = {
    id: "MA_1_2_3",
    indicator: { name: "MA", calcParams: [1, 2, 3] },
    isStack: true,
  };
  assert.deepEqual(styleOf(plain), {});
  assert.equal(chart.created, 0);
});

test("klinecharts colours become chart colours", () => {
  assert.deepEqual(cssChartColor("#FF9600"), paletteColor("#ff9600"));
  assert.deepEqual(cssChartColor("#abc"), paletteColor("#aabbcc"));
  assert.deepEqual(
    cssChartColor("rgba(45, 192, 142, .7)"),
    paletteColor("#2dc08e", 0.7)
  );
  assert.deepEqual(
    cssChartColor("rgb(1 2 3 / 50%)"),
    paletteColor("#010203", 0.5)
  );
  assert.equal(cssChartColor("red"), null);
});
