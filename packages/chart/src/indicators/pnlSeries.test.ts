import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_BOT_PNL_SETTINGS,
  DEFAULT_PNL_SERIES_SETTINGS,
  botPnlSettingsOf,
  pnlHourlyRowsFromReportRows,
  pnlSeriesBars,
  pnlSeriesCalcParams,
  pnlSeriesColors,
  pnlSeriesFromHourlyRows,
  pnlSeriesLineStyles,
  pnlSeriesSettingsOf,
  pnlSeriesValues,
  type PnlSeries,
  type PnlSeriesSettings,
} from "./pnlSeries";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** 2026-11-02 10:00:00 UTC. */
const T0 = Date.UTC(2026, 10, 2, 10, 0, 0);
const at = (minutes: number): number => T0 + minutes * MINUTE;
const bars = (...minutes: number[]) =>
  minutes.map((m) => ({ timestamp: at(m) }));

test("a bar shows the series value at its close, never a later one", () => {
  // The PnL at the close of the 1m bars 10:00 to 10:04.
  const series = {
    time: [at(1), at(2), at(3), at(4), at(5)],
    pnl: [1, 2, 3, 4, 5],
  };
  // 1m bars: each its own close.
  assert.deepEqual(
    pnlSeriesValues(bars(0, 1, 2, 3, 4), series, MINUTE),
    [1, 2, 3, 4, 5]
  );
  // 2m bars: the close at the end of each.
  assert.deepEqual(
    pnlSeriesValues(bars(0, 2, 4), series, 2 * MINUTE),
    [2, 4, 5]
  );
  // A bar still open at the series' end shows its last value.
  assert.deepEqual(pnlSeriesValues(bars(0), series, HOUR), [5]);
});

test("bars before the series or after its end have no value", () => {
  const series = { time: [at(10), at(20)], pnl: [-1, 2] };
  assert.deepEqual(
    pnlSeriesValues(bars(0, 5, 9, 15, 19, 20, 30), series, MINUTE),
    // 10:09 closes at the first time; 10:20 opens at the last.
    [null, null, -1, -1, 2, null, null]
  );
  assert.deepEqual(pnlSeriesValues(bars(0, 1), { time: [], pnl: [] }, MINUTE), [
    null,
    null,
  ]);
});

/** A server run's cumulative rows of the hours 10:00, 11:00 and 12:00 UTC. */
const HOURLY_ROWS = [
  { time: T0, pnl: 3, min_pnl: -1, max_pnl: 4, long_pnl: 3.5, short_pnl: -0.5 },
  {
    time: T0 + HOUR,
    pnl: -2,
    min_pnl: -3,
    max_pnl: 3.5,
    long_pnl: -1,
    short_pnl: -1,
  },
  {
    time: T0 + 2 * HOUR,
    pnl: 1,
    min_pnl: -2,
    max_pnl: 1,
    long_pnl: 1,
    short_pnl: 0,
  },
];

/** The run of `HOURLY_ROWS` ends at 13:00, after its last hour. */
const HOURLY_END = T0 + 3 * HOUR;

test("hourly rows hold from the end of their hour", () => {
  const series = pnlSeriesFromHourlyRows(HOURLY_ROWS.slice(0, 2), HOURLY_END);
  assert.deepEqual(series, {
    time: [T0 + HOUR, T0 + 2 * HOUR],
    pnl: [3, -2],
    // The rows are cumulative: their extremes are taken as they are.
    pnlLow: [-1, -3],
    pnlHigh: [4, 3.5],
    longPnl: [3.5, -1],
    shortPnl: [-0.5, -1],
  });
  // 30m bars: the first hour's value appears at the close of 10:30.
  assert.deepEqual(
    pnlSeriesValues(bars(0, 30, 60, 90, 120), series, 30 * MINUTE),
    [null, 3, 3, -2, null]
  );
});

test("the row of the hour a run ends in holds from the run's end", () => {
  // The run ends at 12:00: its 12:00 row is the end close, the run's final values.
  const series = pnlSeriesFromHourlyRows(HOURLY_ROWS, T0 + 2 * HOUR);
  assert.deepEqual(series.time, [T0 + HOUR, T0 + 2 * HOUR, T0 + 2 * HOUR]);
  // 1h bars: the last bar of the run (11:00) shows the final values, 12:00 is after the end.
  assert.deepEqual(pnlSeriesValues(bars(0, 60, 120), series, HOUR), [
    3,
    1,
    null,
  ]);
  // A run ending inside an hour: that hour's row holds from the end.
  assert.deepEqual(
    pnlSeriesFromHourlyRows(HOURLY_ROWS, T0 + 2 * HOUR + 30 * MINUTE).time,
    [T0 + HOUR, T0 + 2 * HOUR, T0 + 2 * HOUR + 30 * MINUTE]
  );
});

/** Report rows of the hours 10:00, 11:00 and 12:00 UTC (each the change during its hour). */
const REPORT_ROWS = [
  {
    time: T0,
    pnl: 2,
    min_pnl: -1,
    max_pnl: 3,
    long_pnl: 2.5,
    short_pnl: -0.5,
  },
  {
    time: T0 + HOUR,
    pnl: -3,
    min_pnl: -4,
    max_pnl: 0.5,
    long_pnl: -1,
    short_pnl: -2,
  },
  {
    time: T0 + 2 * HOUR,
    pnl: 1,
    min_pnl: 0,
    max_pnl: 1.5,
    long_pnl: 1,
    short_pnl: 0,
  },
];

/** The series of `REPORT_ROWS`, as a "Bot PnL" line gets it. */
const REPORT_SERIES = pnlSeriesFromHourlyRows(
  pnlHourlyRowsFromReportRows(REPORT_ROWS)
);

test("report rows become the cumulative hourly rows of a server run", () => {
  // Running totals; the band of an hour sits on the total at the hour's start: 0, then 2, then -1.
  assert.deepEqual(pnlHourlyRowsFromReportRows(REPORT_ROWS), [
    {
      time: T0,
      pnl: 2,
      min_pnl: -1,
      max_pnl: 3,
      long_pnl: 2.5,
      short_pnl: -0.5,
    },
    {
      time: T0 + HOUR,
      pnl: -1,
      min_pnl: -2,
      max_pnl: 2.5,
      long_pnl: 1.5,
      short_pnl: -2.5,
    },
    {
      time: T0 + 2 * HOUR,
      pnl: 0,
      min_pnl: -1,
      max_pnl: 0.5,
      long_pnl: 2.5,
      short_pnl: -2.5,
    },
  ]);
  // A bot report has no end: every row holds from the end of its hour.
  assert.deepEqual(REPORT_SERIES.time, [
    T0 + HOUR,
    T0 + 2 * HOUR,
    T0 + 3 * HOUR,
  ]);
  assert.deepEqual(pnlSeriesFromHourlyRows(pnlHourlyRowsFromReportRows([])), {
    time: [],
    pnl: [],
    pnlLow: [],
    pnlHigh: [],
    longPnl: [],
    shortPnl: [],
  });
});

test("a bot report draws the lines of a run at the bar close, hidden ones left out", () => {
  const data = { series: REPORT_SERIES, periodMs: HOUR };
  // 1h bars 09:00 to 13:00: 09:00 closes before the first hour ends, 13:00 opens at the end.
  const hourBars = bars(-60, 0, 60, 120, 180);
  assert.deepEqual(pnlSeriesBars(hourBars, data, DEFAULT_PNL_SERIES_SETTINGS), [
    {},
    { pnl: 2, long: 2.5, short: -0.5, high: 3, low: -1, zero: 0 },
    { pnl: -1, long: 1.5, short: -2.5, high: 2.5, low: -2, zero: 0 },
    { pnl: 0, long: 2.5, short: -2.5, high: 0.5, low: -1, zero: 0 },
    {},
  ]);
  assert.deepEqual(
    pnlSeriesBars(hourBars, data, { hidden: ["pnl", "band", "zero"] }),
    [
      {},
      { long: 2.5, short: -0.5 },
      { long: 1.5, short: -2.5 },
      { long: 2.5, short: -2.5 },
      {},
    ]
  );
});

test("below 1h the report steps once per hour; above 1h the band spans the bar's hours", () => {
  const pnlAndBand: PnlSeriesSettings = { hidden: ["long", "short", "zero"] };
  // 30m bars 10:30 to 12:00: 10:30 closes when the 10:00 hour ends, 11:00 still shows it.
  assert.deepEqual(
    pnlSeriesBars(
      bars(30, 60, 90, 120),
      { series: REPORT_SERIES, periodMs: 30 * MINUTE },
      pnlAndBand
    ),
    [
      { pnl: 2, high: 3, low: -1 },
      { pnl: 2, high: 3, low: -1 },
      { pnl: -1, high: 2.5, low: -2 },
      { pnl: -1, high: 2.5, low: -2 },
    ]
  );
  // One 4h bar from 10:00: the values at its close (the last hour) and the band of all three.
  assert.deepEqual(
    pnlSeriesBars(
      bars(0),
      { series: REPORT_SERIES, periodMs: 4 * HOUR },
      DEFAULT_PNL_SERIES_SETTINGS
    ),
    [{ pnl: 0, long: 2.5, short: -2.5, high: 3, low: -2, zero: 0 }]
  );
});

/**
 * A browser run's account at the closes of the 1m bars 10:00 to 10:03: each bar's lowest and
 * highest PnL inside it, and the PnL of each side.
 */
const RUN_SERIES: PnlSeries = {
  time: [at(1), at(2), at(3), at(4)],
  pnl: [0, 1, -1, 2],
  pnlLow: [-0.5, -0.2, -3, -1],
  pnlHigh: [0.5, 1.5, 1, 2.5],
  longPnl: [0, 1.5, 0.5, 3],
  shortPnl: [0, -0.5, -1.5, -1],
};

const ALL_LINES = DEFAULT_PNL_SERIES_SETTINGS;

test("a run draws its PnL, long and short PnL, its band and the zero line at each bar close", () => {
  assert.deepEqual(
    pnlSeriesBars(
      bars(-1, 0, 1, 2, 3, 4),
      { series: RUN_SERIES, periodMs: MINUTE },
      ALL_LINES
    ),
    [
      {},
      { pnl: 0, long: 0, short: 0, high: 0.5, low: -0.5, zero: 0 },
      { pnl: 1, long: 1.5, short: -0.5, high: 1.5, low: -0.2, zero: 0 },
      { pnl: -1, long: 0.5, short: -1.5, high: 1, low: -3, zero: 0 },
      { pnl: 2, long: 3, short: -1, high: 2.5, low: -1, zero: 0 },
      {},
    ]
  );
  // A 2m bar: the values at its close and the band of both minutes inside it.
  assert.deepEqual(
    pnlSeriesBars(
      bars(0, 2),
      { series: RUN_SERIES, periodMs: 2 * MINUTE },
      ALL_LINES
    ),
    [
      { pnl: 1, long: 1.5, short: -0.5, high: 1.5, low: -0.5, zero: 0 },
      { pnl: 2, long: 3, short: -1, high: 2.5, low: -3, zero: 0 },
    ]
  );
});

test("the hidden lines of a run are not drawn", () => {
  const settings: PnlSeriesSettings = { hidden: ["band", "zero", "short"] };
  assert.deepEqual(
    pnlSeriesBars(bars(1), { series: RUN_SERIES, periodMs: MINUTE }, settings),
    [{ pnl: 1, long: 1.5 }]
  );
  assert.deepEqual(
    pnlSeriesBars(
      bars(1),
      { series: RUN_SERIES, periodMs: MINUTE },
      { hidden: ["pnl", "long"] }
    ),
    [{ short: -0.5, high: 1.5, low: -0.2, zero: 0 }]
  );
});

test("settings round-trip through the indicator's calcParams", () => {
  const settings: PnlSeriesSettings = { hidden: ["short", "zero"] };
  assert.deepEqual(pnlSeriesCalcParams(settings), ["short", "zero"]);
  assert.deepEqual(
    pnlSeriesSettingsOf(pnlSeriesCalcParams(settings)),
    settings
  );
  // Hidden lines come back in legend order; unknown values are dropped.
  assert.deepEqual(pnlSeriesSettingsOf(["zero", "trades", "pnl"]), {
    hidden: ["pnl", "zero"],
  });
  // The same object for the same lines, so a line keeps its settings between renders.
  assert.equal(
    pnlSeriesSettingsOf(["zero", "pnl"]),
    pnlSeriesSettingsOf(["pnl", "zero"])
  );
  // A value that is no line hides nothing.
  assert.deepEqual(pnlSeriesSettingsOf(["pnl_range"]), ALL_LINES);
});

test("a bot's line starts with only its PnL drawn; a checked line is drawn too", () => {
  const data = { series: RUN_SERIES, periodMs: MINUTE };
  assert.deepEqual(pnlSeriesBars(bars(0, 1), data, DEFAULT_BOT_PNL_SETTINGS), [
    { pnl: 0 },
    { pnl: 1 },
  ]);
  assert.deepEqual(
    pnlSeriesLineStyles(
      DEFAULT_BOT_PNL_SETTINGS,
      pnlSeriesColors({ main: "#main", long: "#long", short: "#short" }, "#bot")
    ).lines?.map((line) => [line?.color, line?.style]),
    [["#bot", "solid"]]
  );
  // The default goes through the indicator's calcParams unchanged.
  assert.deepEqual(
    pnlSeriesSettingsOf(pnlSeriesCalcParams(DEFAULT_BOT_PNL_SETTINGS)),
    DEFAULT_BOT_PNL_SETTINGS
  );
  // Long PnL checked in its settings: drawn with the PnL.
  assert.deepEqual(
    pnlSeriesBars(
      bars(1),
      data,
      botPnlSettingsOf({ hidden: ["short", "band", "zero"] })
    ),
    [{ pnl: 1, long: 1.5 }]
  );
  // Every line checked: every line drawn, as "Backtest PnL" by default.
  assert.deepEqual(botPnlSettingsOf({ hidden: [] }), ALL_LINES);
});

test("a bot's kept settings without known lines fall back to the Bot PnL default", () => {
  // Settings kept from the Source setting carry no `hidden`.
  assert.deepEqual(botPnlSettingsOf({}), DEFAULT_BOT_PNL_SETTINGS);
  assert.deepEqual(
    botPnlSettingsOf({ hidden: ["volume"] }),
    DEFAULT_BOT_PNL_SETTINGS
  );
  // The same object as the default the consumer keeps, so the line keeps its settings.
  assert.equal(
    botPnlSettingsOf({}),
    botPnlSettingsOf(DEFAULT_BOT_PNL_SETTINGS)
  );
  assert.deepEqual(botPnlSettingsOf({ hidden: ["band", "volume"] }), {
    hidden: ["band"],
  });
  const kept: PnlSeriesSettings = { hidden: ["long", "short"] };
  assert.deepEqual(botPnlSettingsOf(kept), kept);
});

test("each line takes the colour of its role; the band and the short PnL are dashed", () => {
  const theme = { main: "#main", long: "#long", short: "#short" };
  const styles = (settings: PnlSeriesSettings, color?: string) =>
    pnlSeriesLineStyles(settings, pnlSeriesColors(theme, color)).lines?.map(
      (line) => [line?.color, line?.style]
    );
  assert.deepEqual(styles(ALL_LINES), [
    ["#main", "solid"],
    ["#long", "solid"],
    ["#short", "dashed"],
    ["#main", "dashed"],
    ["#main", "dashed"],
  ]);
  assert.deepEqual(styles({ hidden: ["long", "band"] }), [
    ["#main", "solid"],
    ["#short", "dashed"],
  ]);
  // A bot line: its colour for the PnL and its band; the long and short PnL keep the theme's.
  assert.deepEqual(styles(ALL_LINES, "#bot"), [
    ["#bot", "solid"],
    ["#long", "solid"],
    ["#short", "dashed"],
    ["#bot", "dashed"],
    ["#bot", "dashed"],
  ]);
});

test("a server run's rows step once per hour below 1h; above 1h the band spans the bar's hours", () => {
  const series = pnlSeriesFromHourlyRows(HOURLY_ROWS, HOURLY_END);
  // 30m bars 10:30 to 12:00: 10:30 closes when the 10:00 hour ends, 11:00 still shows it.
  assert.deepEqual(
    pnlSeriesBars(
      bars(30, 60, 90, 120),
      { series, periodMs: 30 * MINUTE },
      ALL_LINES
    ),
    [
      { pnl: 3, long: 3.5, short: -0.5, high: 4, low: -1, zero: 0 },
      { pnl: 3, long: 3.5, short: -0.5, high: 4, low: -1, zero: 0 },
      { pnl: -2, long: -1, short: -1, high: 3.5, low: -3, zero: 0 },
      { pnl: -2, long: -1, short: -1, high: 3.5, low: -3, zero: 0 },
    ]
  );
  // One 4h bar from 10:00: the values at its close (the last hour), the band of all three.
  assert.deepEqual(
    pnlSeriesBars(bars(0), { series, periodMs: 4 * HOUR }, ALL_LINES),
    [{ pnl: 1, long: 1, short: 0, high: 4, low: -3, zero: 0 }]
  );
});
