import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTO_FIB_LEVELS } from "@ltx-lab/ta";
import type {
  Indicator,
  IndicatorPolygonStyle,
  IndicatorStyle,
  KLineData,
  SmoothLineStyle,
} from "klinecharts";

import { realBarCount, restIndex } from "../forecast/forecastData";
import {
  CANDLE_PANE_ID,
  type PaneStateView,
} from "../indicators/indicatorOperations";
import {
  BACKTEST_PNL_INDICATOR,
  BOT_PNL_INDICATOR,
  DEFAULT_BOT_PNL_SETTINGS,
  DEFAULT_PNL_SERIES_SETTINGS,
  pnlSeriesBars,
  pnlSeriesCalcParams,
  pnlSeriesFromHourlyRows,
  pnlSeriesTemplate,
  type PnlSeriesBar,
  type PnlSeriesSettings,
} from "../indicators/pnlSeries";
import type { ChartSettingsStatusLine } from "../types/client/chart";
import type { FigureWalkContext } from "../utils/indicatorTooltip";
import {
  barDayOf,
  barLegendValues,
  indicatorMoreParts,
  indicatorRowParts,
  lastBarBeforeDay,
  legendRowActions,
  legendRowKind,
  legendTitleParts,
  paneButtonSet,
  paneButtonsShown,
  paneStateChoices,
  symbolRowParts,
  wrappingLegendTitleParts,
  type SymbolRowInput,
} from "./legendValues";

const MINUTE = 60_000;

/** Expanded panes, top to bottom. */
function normalPanes(...ids: string[]): PaneStateView[] {
  return ids.map((id) => ({ id, state: "normal" }));
}
const HOUR = 3_600_000;
/** 2026-03-02 00:00 UTC. */
const DAY_START = Date.UTC(2026, 2, 2);

function bar(
  timestamp: number,
  open: number,
  close: number,
  volume?: number
): KLineData {
  return {
    timestamp,
    open,
    high: Math.max(open, close) + 1,
    low: Math.min(open, close) - 1,
    close,
    ...(volume === undefined ? {} : { volume }),
  };
}

/** The last bar of the previous day closes at 100; today's bars close at 98, 101, 99. */
const BARS: readonly KLineData[] = [
  bar(DAY_START - HOUR, 99, 100, 10),
  bar(DAY_START, 100, 98, 20),
  bar(DAY_START + HOUR, 98, 101, 32_540_000),
  bar(DAY_START + 2 * HOUR, 101, 99, 40),
];

const STATUS_LINE: ChartSettingsStatusLine = {
  title: true,
  titleFormat: "description",
  ohlc: true,
  change: true,
  volume: false,
  lastDayChange: false,
  background: true,
  backgroundOpacity: 50,
  indicatorTitles: true,
  indicatorInputs: true,
  indicatorValues: true,
  collapsed: false,
};

function symbolRow(overrides: Partial<SymbolRowInput> = {}) {
  const bars = overrides.bars ?? BARS;
  return symbolRowParts({
    statusLine: STATUS_LINE,
    symbol: { symbol: "BASEQUOTE", name: "Base Quote" },
    symbolKey: "exchange#basequote#swap",
    bars,
    dayBars: bars,
    index: null,
    compareRule: "current_open",
    timeZone: "UTC",
    previousDayBar: null,
    formatPrice: (value) => value.toFixed(2),
    formatVolume: (value) => `${(value / 1_000_000).toFixed(2)}M`,
    ...overrides,
  });
}

test("O H L C and the change follow the crosshair bar, else the last bar", () => {
  const atCrosshair = symbolRow({ index: 2 });
  assert.deepEqual(atCrosshair.ohlc, {
    open: "98.00",
    high: "102.00",
    low: "97.00",
    close: "101.00",
    direction: "up",
  });
  assert.deepEqual(atCrosshair.change, {
    text: "+3.00 (+3.06%)",
    direction: "up",
  });

  const atLastBar = symbolRow();
  assert.equal(atLastBar.ohlc?.close, "99.00");
  assert.equal(atLastBar.ohlc?.direction, "down");
  assert.deepEqual(atLastBar.change, {
    text: "\u22122.00 (\u22121.98%)",
    direction: "down",
  });

  assert.equal(symbolRow({ index: 99 }).ohlc?.close, "99.00");
  assert.equal(symbolRow({ index: 0 }).change, null, "no previous close");
  assert.equal(symbolRow({ bars: [] }).ohlc, null);
});

test("the bar colour follows the candle compare rule", () => {
  // Bar 1 opens at 100 and closes at 98, after a close of 100.
  assert.equal(barLegendValues(BARS, 1, "current_open")?.direction, "down");
  const gapUp = [bar(0, 100, 100), bar(HOUR, 105, 104)];
  assert.equal(barLegendValues(gapUp, 1, "current_open")?.direction, "down");
  assert.equal(barLegendValues(gapUp, 1, "previous_close")?.direction, "up");
});

test("the app's market label is the description when the name is the ticker", () => {
  // The trade page lists a symbol with its ticker as `name` and its market picker label.
  const symbol = {
    symbol: "base-quote-swap",
    name: "base-quote-swap",
    market_label: "base/quote",
  };
  const formats: ChartSettingsStatusLine["titleFormat"][] = [
    "description",
    "ticker",
    "ticker_description",
  ];
  const titles = formats.map(
    (titleFormat) =>
      symbolRow({ symbol, statusLine: { ...STATUS_LINE, titleFormat } }).title
  );
  assert.deepEqual(titles, [
    "base/quote",
    "base-quote-swap",
    "base-quote-swap · base/quote",
  ]);
  assert.equal(
    symbolRow({ symbol: { ...symbol, market_label: "" } }).title,
    "base-quote-swap",
    "an empty market label: the name"
  );
});

test("status line flags hide parts and pick the title format", () => {
  assert.equal(symbolRow().title, "Base Quote");
  assert.equal(
    symbolRow({
      statusLine: { ...STATUS_LINE, titleFormat: "ticker" },
    }).title,
    "BASEQUOTE"
  );
  assert.equal(
    symbolRow({
      statusLine: { ...STATUS_LINE, titleFormat: "ticker_description" },
    }).title,
    "BASEQUOTE · Base Quote"
  );
  assert.equal(
    symbolRow({ symbol: null }).title,
    "exchange#basequote#swap",
    "the symbol key while the symbol is unknown"
  );

  const hidden = symbolRow({
    statusLine: { ...STATUS_LINE, title: false, ohlc: false, change: false },
  });
  assert.equal(hidden.title, null);
  assert.equal(hidden.ohlc, null);
  assert.equal(hidden.change, null);

  assert.equal(symbolRow().volume, null, "Volume is off by default");
  assert.deepEqual(
    symbolRow({
      index: 2,
      statusLine: { ...STATUS_LINE, volume: true },
    }).volume,
    { text: "32.54M", direction: "up" }
  );

  assert.equal(symbolRow().lastDayChange, null, "Last day change is off");
  assert.deepEqual(
    symbolRow({
      index: 1,
      statusLine: { ...STATUS_LINE, lastDayChange: true },
    }).lastDayChange,
    { text: "\u22121.00 (\u22121.00%)", direction: "down" },
    "the last close against the previous day's last close, whatever the crosshair"
  );
  assert.equal(
    symbolRow({
      timeZone: "Etc/GMT+3",
      statusLine: { ...STATUS_LINE, lastDayChange: true },
    }).lastDayChange,
    null,
    "three hours behind UTC every bar is on the same day"
  );
});

test("the last day change takes the previous day's bar loaded before bars that start on the last day", () => {
  const today = BARS.slice(1);
  const lastDay = { ...STATUS_LINE, lastDayChange: true };
  assert.equal(
    symbolRow({ bars: today, statusLine: lastDay }).lastDayChange,
    null,
    "a 1m chart's first page starts on the last bar's day: nothing to compare with"
  );
  assert.deepEqual(
    symbolRow({
      bars: today,
      statusLine: lastDay,
      previousDayBar: bar(DAY_START - MINUTE, 99, 100),
    }).lastDayChange,
    { text: "\u22121.00 (\u22121.00%)", direction: "down" },
    "the same value the chart shows when its bars reach the previous day"
  );
  assert.deepEqual(
    symbolRow({
      statusLine: lastDay,
      previousDayBar: bar(DAY_START - 2 * HOUR, 90, 90),
    }).lastDayChange,
    { text: "\u22121.00 (\u22121.00%)", direction: "down" },
    "bars that reach the previous day keep their own bar of it"
  );
  assert.equal(
    symbolRow({
      bars: today,
      statusLine: STATUS_LINE,
      previousDayBar: bar(DAY_START - MINUTE, 99, 100),
    }).lastDayChange,
    null,
    "Last day change off"
  );
});

test("with forecast candles in the data the row rests on the last real bar and its day change", () => {
  // Forecast candles from 22:00 to the next day's 00:00 after the last real bar (02:00, 99).
  const list: readonly KLineData[] = [
    ...BARS,
    { ...bar(DAY_START + 22 * HOUR, 99, 120, 5), forecast: true },
    { ...bar(DAY_START + 24 * HOUR, 120, 130, 6), forecast: true },
  ];
  const real = list.slice(0, realBarCount(list));
  const lastDay = { ...STATUS_LINE, lastDayChange: true };
  const rest = symbolRow({
    bars: list,
    dayBars: real,
    index: restIndex(list),
    statusLine: lastDay,
  });
  assert.equal(
    rest.ohlc?.close,
    "99.00",
    "the last real bar, not the forecast end"
  );
  assert.deepEqual(
    rest.lastDayChange,
    { text: "\u22121.00 (\u22121.00%)", direction: "down" },
    "the last real close against the previous day's, though the forecast ends on the next day"
  );
  const hovered = symbolRow({
    bars: list,
    dayBars: real,
    index: 5,
    statusLine: lastDay,
  });
  assert.equal(
    hovered.ohlc?.close,
    "130.00",
    "a forecast candle under the crosshair"
  );
  assert.deepEqual(hovered.lastDayChange, rest.lastDayChange);
  // Without forecast candles the rest bar is the last bar.
  assert.equal(restIndex(BARS), null);
});

test("the last bar before a day is the one before that day's bars; none when every bar is on it", () => {
  const dayOf = barDayOf("UTC");
  const day = dayOf(DAY_START);
  const [yesterday, ...today] = BARS;
  assert.equal(lastBarBeforeDay(BARS, day, dayOf), yesterday);
  assert.equal(lastBarBeforeDay(today, day, dayOf), null);
  assert.equal(lastBarBeforeDay([], day, dayOf), null);
  const earlier = [
    bar(DAY_START - 3 * HOUR, 1, 2),
    bar(DAY_START - 2 * HOUR, 2, 3),
  ];
  assert.equal(
    lastBarBeforeDay(earlier, day, dayOf),
    earlier[1],
    "a page wholly before the day: its last bar"
  );
  const utcPlus7 = barDayOf("Etc/GMT-7");
  assert.equal(
    lastBarBeforeDay(BARS, utcPlus7(DAY_START + 2 * HOUR), utcPlus7),
    null,
    "seven hours ahead of UTC every bar is on 2026-03-02"
  );
});

function line(color: string): SmoothLineStyle {
  return { style: "solid", smooth: false, size: 1, color, dashedValue: [] };
}

function polygon(noChangeColor: string): IndicatorPolygonStyle {
  return {
    style: "fill",
    borderStyle: "solid",
    borderSize: 1,
    borderDashedValue: [],
    upColor: "#00ff00",
    downColor: "#ff0000",
    noChangeColor,
  };
}

const TOOLTIP_TEXT = {
  color: "#cccccc",
  size: 12,
  family: "sans-serif",
  weight: "normal",
  marginLeft: 0,
  marginTop: 0,
  marginRight: 0,
  marginBottom: 0,
};

const STYLES: IndicatorStyle = {
  ohlc: {
    compareRule: "current_open",
    upColor: "#00ff00",
    downColor: "#ff0000",
    noChangeColor: "#888888",
  },
  bars: [polygon("#bar000")],
  lines: [line("#line01"), line("#line02"), line("#line03")],
  circles: [polygon("#circle")],
  texts: [],
  lastValueMark: {
    show: false,
    text: {
      show: false,
      style: "fill",
      color: "#ffffff",
      size: 12,
      family: "sans-serif",
      weight: "normal",
      borderStyle: "solid",
      borderDashedValue: [],
      borderSize: 0,
      borderColor: "#000000",
      borderRadius: 0,
      paddingLeft: 0,
      paddingTop: 0,
      paddingRight: 0,
      paddingBottom: 0,
    },
  },
  tooltip: {
    offsetLeft: 0,
    offsetTop: 0,
    offsetRight: 0,
    offsetBottom: 0,
    showRule: "none",
    showType: "standard",
    features: [],
    title: { ...TOOLTIP_TEXT, show: true, showName: true, showParams: true },
    legend: { ...TOOLTIP_TEXT, defaultValue: "n/a" },
  },
};

const WALK: FigureWalkContext = {
  styles: STYLES,
  barSpace: { bar: 6, halfBar: 3, gapBar: 8, halfGapBar: 4 },
  formatValue: (value, { precision, shouldFormatBigNumber }) =>
    shouldFormatBigNumber
      ? `${(value / 1_000_000).toFixed(2)}M`
      : value.toFixed(precision),
};

type IndicatorFields<D> = Pick<
  Indicator<D>,
  "name" | "calcParams" | "figures" | "result"
> &
  Partial<Indicator<D>>;

function indicatorOf<D>(fields: IndicatorFields<D>): Indicator<D> {
  return {
    id: fields.name,
    paneId: CANDLE_PANE_ID,
    yAxisId: "axis",
    shortName: fields.name,
    precision: 2,
    shouldOhlc: false,
    shouldFormatBigNumber: false,
    visible: true,
    zLevel: 0,
    extendData: null,
    series: "normal",
    minValue: null,
    maxValue: null,
    styles: null,
    shouldUpdate: null,
    calc: () => fields.result,
    regenerateFigures: null,
    createTooltipDataSource: null,
    draw: null,
    ...fields,
  };
}

type MovingAverageRow = { ma5?: number; ma10?: number };

const MA = indicatorOf<MovingAverageRow>({
  name: "MA",
  calcParams: [5, 10],
  figures: [
    { key: "ma5", title: "MA5: ", type: "line" },
    { key: "ma10", title: "MA10: ", type: "line" },
    { key: "hidden", type: "line" },
  ],
  result: [{ ma5: 1, ma10: 2 }, { ma5: 1.5 }],
});

test("indicator rows show each titled figure's value in its colour", () => {
  const atCrosshair = indicatorRowParts(MA, 0, WALK, STATUS_LINE);
  assert.equal(atCrosshair.title, "MA");
  assert.equal(atCrosshair.inputs, "5, 10");
  assert.deepEqual(
    atCrosshair.values.map(({ key, text, color }) => ({ key, text, color })),
    [
      { key: "ma5", text: "1.00", color: "#line01" },
      { key: "ma10", text: "2.00", color: "#line02" },
    ]
  );

  const atLastBar = indicatorRowParts(MA, null, WALK, STATUS_LINE);
  assert.deepEqual(
    atLastBar.values.map(({ text, value }) => ({ text, value })),
    [
      { text: "1.50", value: 1.5 },
      { text: "n/a", value: null },
    ]
  );

  const ownColours = indicatorOf<MovingAverageRow>({
    ...MA,
    styles: { lines: [line("#own001")] },
  });
  assert.deepEqual(
    indicatorRowParts(ownColours, 0, WALK, STATUS_LINE).values.map(
      ({ color }) => color
    ),
    ["#own001", "#own001"],
    "the indicator's own line styles come first, in turn"
  );

  assert.deepEqual(
    indicatorRowParts({ ...MA, visible: false }, 0, WALK, STATUS_LINE).values,
    [],
    "a hidden indicator shows no values"
  );

  assert.deepEqual(
    indicatorRowParts(MA, 5, WALK, STATUS_LINE).values.map(({ text }) => text),
    ["1.50", "n/a"],
    "a crosshair past the last bar shows the last bar's values"
  );
});

/** A server run's two hours, 00:00 and 01:00; the run ends at 01:30. */
const RUN_PNL = {
  series: pnlSeriesFromHourlyRows(
    [
      {
        time: DAY_START,
        pnl: 10,
        min_pnl: -2,
        max_pnl: 12,
        long_pnl: 15,
        short_pnl: -5,
      },
      {
        time: DAY_START + HOUR,
        pnl: 25,
        min_pnl: 8,
        max_pnl: 30,
        long_pnl: 20,
        short_pnl: 5,
      },
    ],
    DAY_START + HOUR + 30 * MINUTE
  ),
  periodMs: HOUR,
};

/** A PnL series over the hourly bars 23:00 (before the run) … 03:00 (after its end). */
function pnlSeriesOf(
  name: string,
  settings: PnlSeriesSettings
): Indicator<PnlSeriesBar> {
  const bars = [-1, 0, 1, 2, 3].map((hour) => ({
    timestamp: DAY_START + hour * HOUR,
  }));
  const calcParams = pnlSeriesCalcParams(settings);
  return indicatorOf<PnlSeriesBar>({
    name,
    calcParams,
    figures: pnlSeriesTemplate(name).regenerateFigures?.(calcParams) ?? [],
    result: pnlSeriesBars(bars, RUN_PNL, settings),
  });
}

function pnlValues(
  indicator: Indicator<PnlSeriesBar>,
  index: number | null
): (number | null)[] {
  return indicatorRowParts(indicator, index, WALK, STATUS_LINE).values.map(
    ({ value }) => value
  );
}

test("a PnL series row shows no values at bars outside its series", () => {
  const run = pnlSeriesOf(BACKTEST_PNL_INDICATOR, DEFAULT_PNL_SERIES_SETTINGS);
  assert.deepEqual(
    pnlValues(run, 1),
    [10, 15, -5, 12, -2],
    "PnL, Long, Short, Max and Min at the close of the 00:00 bar"
  );
  assert.deepEqual(
    pnlValues(run, 2),
    [25, 20, 5, 30, 8],
    "the run's last bar shows its final values"
  );
  assert.deepEqual(pnlValues(run, 3), [], "a bar after the run's end");
  assert.deepEqual(pnlValues(run, 4), []);
  assert.deepEqual(
    pnlValues(run, null),
    [],
    "without a crosshair: the last bar, after the run's end"
  );
  assert.deepEqual(pnlValues(run, 0), [], "a bar before the run");
  assert.equal(
    indicatorRowParts(run, 3, WALK, STATUS_LINE).title,
    BACKTEST_PNL_INDICATOR,
    "the name stays"
  );

  const bot = pnlSeriesOf(BOT_PNL_INDICATOR, DEFAULT_BOT_PNL_SETTINGS);
  assert.deepEqual(pnlValues(bot, 2), [25], "a Bot PnL line inside its series");
  assert.deepEqual(pnlValues(bot, 3), [], "and after it ends");
  assert.deepEqual(pnlValues(bot, 0), []);
});

type VolumeRow = { volume: number; open: number; close: number };

test("the Volume row is 'Vol' with its bar coloured as the candle", () => {
  const volume = indicatorOf<VolumeRow>({
    name: "VOL",
    shortName: "VOL",
    calcParams: [],
    shouldFormatBigNumber: true,
    figures: [
      {
        key: "volume",
        title: "VOLUME: ",
        type: "bar",
        styles: ({ data }) => {
          const current = data.current;
          return {
            color:
              current !== null && current.close < current.open
                ? "#down01"
                : "#up0001",
          };
        },
      },
    ],
    result: [
      { volume: 32_540_000, open: 2, close: 1 },
      { volume: 1_000_000, open: 1, close: 2 },
    ],
  });
  const row = indicatorRowParts(volume, 0, WALK, STATUS_LINE);
  assert.equal(row.title, "Vol");
  assert.equal(row.inputs, null, "no inputs without calc params");
  assert.deepEqual(
    row.values.map(({ text, color }) => ({ text, color })),
    [{ text: "32.54M", color: "#down01" }]
  );
  assert.equal(
    indicatorRowParts(volume, 1, WALK, STATUS_LINE).values[0]?.color,
    "#up0001"
  );
});

test("choice inputs read as the option the Inputs tab shows, not its stored index", () => {
  const profile = indicatorOf<MovingAverageRow>({
    name: "Visible range volume profile",
    shortName: "VRVP",
    calcParams: [0, 24, 0, 70, 30, 1],
    figures: [],
    result: [],
  });
  const row = indicatorRowParts(profile, null, WALK, STATUS_LINE);
  assert.equal(row.title, "VRVP");
  assert.equal(row.inputs, "Number of rows, 24, Up/Down, 70, 30, Right");
  assert.equal(
    indicatorRowParts(
      { ...profile, calcParams: [1, 24, 2, 70, 30, 5] },
      null,
      WALK,
      STATUS_LINE
    ).inputs,
    "Ticks per row, 24, Delta, 70, 30, Right",
    "an index past the options reads as the last one, as the Inputs tab selects it"
  );
});

test("Auto fib rows show only the inputs TradingView's status line shows", () => {
  // The registrations' calcParams: own inputs, Reverse, the display inputs, then the 22
  // levels as (show, value) pairs.
  const display = [0, 2, 1, 1, 0, 0, 85];
  const levels = AUTO_FIB_LEVELS.flatMap((level) => [
    level.shown ? 1 : 0,
    level.value,
  ]);
  const extension = indicatorOf<MovingAverageRow>({
    name: "Auto fib extension",
    calcParams: [10, ...display, ...levels],
    figures: [],
    result: [],
  });
  assert.equal(extension.calcParams.length, 52);
  assert.equal(
    indicatorRowParts(extension, null, WALK, STATUS_LINE).inputs,
    "10",
    "Depth only: Reverse, the display inputs and the levels are Data Window inputs"
  );
  assert.equal(
    indicatorRowParts(
      { ...extension, calcParams: [12, 1, 3, 0, 0, 1, 1, 40, ...levels] },
      null,
      WALK,
      STATUS_LINE
    ).inputs,
    "12",
    "changed display inputs stay out of the row"
  );
  const retracement = indicatorOf<MovingAverageRow>({
    name: "Auto fib retracement",
    calcParams: [3, 10, ...display, ...levels],
    figures: [],
    result: [],
  });
  assert.equal(
    indicatorRowParts(retracement, null, WALK, STATUS_LINE).inputs,
    "3, 10",
    "Deviation and Depth"
  );
});

test("status line flags hide indicator titles, inputs and values", () => {
  const row = indicatorRowParts(MA, 0, WALK, {
    indicatorTitles: false,
    indicatorInputs: false,
    indicatorValues: false,
  });
  assert.deepEqual(row, { title: null, inputs: null, values: [] });

  const botPnl = indicatorOf<MovingAverageRow>({
    ...MA,
    name: BOT_PNL_INDICATOR,
    shortName: "Bot PnL · Grid",
    calcParams: ["band"],
  });
  const botRow = indicatorRowParts(botPnl, 0, WALK, STATUS_LINE);
  assert.equal(botRow.title, "Bot PnL · Grid", "one row per bot, named by it");
  assert.equal(
    botRow.inputs,
    null,
    "like Backtest PnL, its hidden lines are no inputs"
  );
});

test("a cut legend name keeps its last word, so two bot lines stay apart", () => {
  const first = legendTitleParts("Bot PnL · Test grid - abc-usdt-swap #216");
  const second = legendTitleParts("Bot PnL · Test grid - abc-usdt-swap #230");
  assert.equal(first.head, second.head, "the part that is cut is the same");
  assert.deepEqual(
    [first.tail, second.tail],
    [" #216", " #230"],
    "the part kept after the ellipsis tells them apart"
  );
  assert.equal(
    first.head + first.tail,
    "Bot PnL · Test grid - abc-usdt-swap #216",
    "together they are the name"
  );
  assert.deepEqual(
    legendTitleParts("RSI"),
    { head: "RSI", tail: "" },
    "a one-word name is cut as a whole"
  );
});

test("a wrapping legend row keeps a name's last word whole, and a one-word name whole", () => {
  assert.deepEqual(
    wrappingLegendTitleParts("Bot PnL · Test grid - abc-usdt-swap #216"),
    legendTitleParts("Bot PnL · Test grid - abc-usdt-swap #216"),
    "a name of more words keeps only its last word whole"
  );
  assert.deepEqual(
    wrappingLegendTitleParts("RSI"),
    { head: "", tail: "RSI" },
    "a one-word name is all kept: nothing of it is cut"
  );
});

test("read-only rows have no actions; stored rows have all, locked ones no settings or remove", () => {
  const owners = { saved: new Set(["MA"]), delegated: new Set(["compare"]) };
  const readOnly = legendRowKind({ id: "program_rsi", name: "RSI" }, owners);
  assert.equal(readOnly, "read_only");
  assert.deepEqual(
    legendRowActions(readOnly, {
      locked: false,
      seriesSettings: true,
      seriesRemovable: true,
    }),
    { hide: false, settings: false, remove: false, more: false }
  );
  assert.deepEqual(
    indicatorMoreParts(
      readOnly,
      { name: "RSI", paneId: CANDLE_PANE_ID },
      normalPanes(CANDLE_PANE_ID)
    ),
    {
      moveTo: null,
      paneAbove: false,
      paneBelow: false,
      stored: false,
      maximize: false,
      collapse: false,
    }
  );

  const delegated = legendRowKind({ id: "MA", name: "compare" }, owners);
  assert.equal(delegated, "delegated", "its row is rendered by another part");
  assert.equal(
    legendRowActions(delegated, {
      locked: false,
      seriesSettings: true,
      seriesRemovable: true,
    }).more,
    false
  );

  const stored = legendRowKind({ id: "MA", name: "MA" }, owners);
  assert.equal(stored, "saved");
  const options = {
    locked: false,
    seriesSettings: false,
    seriesRemovable: false,
  };
  assert.deepEqual(legendRowActions(stored, options), {
    hide: true,
    settings: true,
    remove: true,
    more: true,
  });
  assert.deepEqual(legendRowActions(stored, { ...options, locked: true }), {
    hide: true,
    settings: false,
    remove: false,
    more: true,
  });

  const series = legendRowKind(
    { id: "bot_pnl_1", name: BOT_PNL_INDICATOR },
    owners
  );
  assert.equal(series, "series");
  assert.deepEqual(legendRowActions(series, options), {
    hide: true,
    settings: false,
    remove: false,
    more: true,
  });
  assert.equal(
    indicatorMoreParts(
      series,
      { name: BOT_PNL_INDICATOR, paneId: "p" },
      normalPanes("p")
    ).moveTo,
    "bot_pnl",
    "a Bot PnL line moves between the shared pane and a new pane"
  );
  assert.deepEqual(
    indicatorMoreParts(
      stored,
      { name: "MA", paneId: "b" },
      normalPanes("a", "b", "c")
    ),
    {
      moveTo: "panes",
      paneAbove: true,
      paneBelow: true,
      stored: true,
      maximize: true,
      collapse: true,
    }
  );
  // The More menu of a row in the only expanded pane: no Collapse pane.
  assert.deepEqual(
    indicatorMoreParts(stored, { name: "MA", paneId: CANDLE_PANE_ID }, [
      { id: CANDLE_PANE_ID, state: "normal" },
      { id: "rsi", state: "minimize" },
    ]),
    {
      moveTo: "panes",
      paneAbove: false,
      paneBelow: true,
      stored: true,
      maximize: true,
      collapse: false,
    }
  );
});

test("pane buttons show on hover, always or never; the price pane moves but has no Remove", () => {
  assert.equal(paneButtonsShown("hover", true), true);
  assert.equal(paneButtonsShown("hover", false), false);
  assert.equal(paneButtonsShown("always", false), true);
  assert.equal(paneButtonsShown("hidden", true), false);

  // The only pane has nothing to give its height to or take it from: no pane buttons.
  assert.deepEqual(
    paneButtonSet(CANDLE_PANE_ID, normalPanes(CANDLE_PANE_ID), true),
    []
  );
  const sequence = normalPanes(CANDLE_PANE_ID, "rsi", "macd");
  assert.deepEqual(paneButtonSet(CANDLE_PANE_ID, sequence, true), [
    "move_down",
    "maximize",
    "collapse",
  ]);
  // After RSI's Move pane up the price pane is in the middle: it moves both ways.
  assert.deepEqual(
    paneButtonSet(
      CANDLE_PANE_ID,
      normalPanes("rsi", CANDLE_PANE_ID, "macd"),
      true
    ),
    ["move_up", "move_down", "maximize", "collapse"]
  );
  assert.deepEqual(
    paneButtonSet(CANDLE_PANE_ID, normalPanes("rsi", CANDLE_PANE_ID), false),
    ["move_up", "maximize", "collapse"]
  );
  assert.deepEqual(paneButtonSet("rsi", sequence, true), [
    "move_up",
    "move_down",
    "maximize",
    "collapse",
    "remove",
  ]);
  assert.deepEqual(paneButtonSet("macd", sequence, false), [
    "move_up",
    "maximize",
    "collapse",
  ]);
  // RSI collapsed: the price pane is the last expanded pane and keeps its height.
  const rsiCollapsed: PaneStateView[] = [
    { id: CANDLE_PANE_ID, state: "normal" },
    { id: "rsi", state: "minimize" },
  ];
  assert.deepEqual(paneButtonSet(CANDLE_PANE_ID, rsiCollapsed, true), [
    "move_down",
    "maximize",
  ]);
  assert.deepEqual(paneButtonSet("rsi", rsiCollapsed, true), [
    "move_up",
    "maximize",
    "collapse",
    "remove",
  ]);
});

test("a pane collapses only while another pane stays expanded; Restore and Expand always show", () => {
  // The only pane: Maximize has no other pane to take the room from, Collapse none to give
  // its height to.
  assert.deepEqual(
    paneStateChoices(CANDLE_PANE_ID, normalPanes(CANDLE_PANE_ID)),
    { maximize: false, collapse: false }
  );
  assert.deepEqual(
    paneStateChoices("rsi", normalPanes(CANDLE_PANE_ID, "rsi")),
    { maximize: true, collapse: true }
  );
  // Every other pane is collapsed: this one is the last expanded pane.
  const lastExpanded: PaneStateView[] = [
    { id: CANDLE_PANE_ID, state: "minimize" },
    { id: "rsi", state: "normal" },
    { id: "macd", state: "minimize" },
  ];
  assert.deepEqual(paneStateChoices("rsi", lastExpanded), {
    maximize: true,
    collapse: false,
  });
  assert.deepEqual(
    paneStateChoices(CANDLE_PANE_ID, lastExpanded),
    { maximize: true, collapse: true },
    "a collapsed pane expands"
  );
  // A maximized pane gives its room back to collapsed panes only by Restore.
  assert.deepEqual(
    paneStateChoices("rsi", [
      { id: CANDLE_PANE_ID, state: "minimize" },
      { id: "rsi", state: "maximize" },
    ]),
    { maximize: true, collapse: false }
  );
  assert.deepEqual(
    paneStateChoices(CANDLE_PANE_ID, [
      { id: CANDLE_PANE_ID, state: "maximize" },
      { id: "rsi", state: "normal" },
    ]),
    { maximize: true, collapse: true }
  );
  // The only pane left collapsed (its expanded neighbour removed) still expands.
  assert.deepEqual(
    paneStateChoices(CANDLE_PANE_ID, [
      { id: CANDLE_PANE_ID, state: "minimize" },
    ]),
    { maximize: false, collapse: true }
  );
});
