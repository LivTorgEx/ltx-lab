import assert from "node:assert/strict";
import { test } from "node:test";

import { CHART_SETTINGS_DF, VOLUME_OVERLAY, parseChartSettings } from "./chart";

const SYMBOL = "EXCHANGE#BASE-QUOTE#SWAP";

/** What the chart writes and reads back: the stored JSON text of `settings`. */
function roundTrip(settings: ReturnType<typeof parseChartSettings>) {
  return parseChartSettings(JSON.stringify(settings));
}

const TODAY_INDICATORS = [
  {
    id: "EMA_25",
    indicator: { name: "EMA", calcParams: [25] },
    isStack: true,
    paneOptions: { id: "candle_pane" },
  },
  {
    id: "LTE_RSI_14",
    indicator: { name: "LTE_RSI", calcParams: [14], visible: false },
    isStack: true,
  },
  { id: "pSAR", indicator: { name: "pSAR" }, isStack: true },
];

test("settings stored before the display fields load unchanged and the new fields default", () => {
  // Unversioned document of the previous format, as the chart wrote it.
  const stored = JSON.stringify({
    timeframe: 300,
    indicators: TODAY_INDICATORS,
    orderBook: { show: false },
    position: { showFinished: true },
    klinechart: { mode: "strong_magnet" },
  });

  assert.deepEqual(parseChartSettings(stored), {
    ...CHART_SETTINGS_DF,
    timeframe: 300,
    indicators: TODAY_INDICATORS,
    orderBook: { show: false },
    position: { showFinished: true },
    klinechart: { mode: "strong_magnet" },
  });
});

test("every key stored today decodes unchanged and writes back equal", () => {
  const stored = {
    schemaVersion: 1,
    timeframe: 900,
    favoriteTimeframes: [60, 3600],
    indicators: TODAY_INDICATORS,
    klinechart: { mode: "weak_magnet" },
    orderBook: { show: false },
    orderHistory: { show: false },
    position: { showFinished: true },
    chartType: "heikin_ashi",
    priceScale: "log",
    compare: [{ symbolKey: SYMBOL }],
    drawings: { visible: false },
  };

  const settings = parseChartSettings(JSON.stringify(stored));

  assert.equal(settings.timeframe, 900);
  assert.deepEqual(settings.favoriteTimeframes, [60, 3600]);
  assert.deepEqual(settings.indicators, TODAY_INDICATORS);
  assert.deepEqual(settings.klinechart, { mode: "weak_magnet" });
  assert.deepEqual(settings.orderBook, { show: false });
  assert.deepEqual(settings.orderHistory, { show: false });
  assert.deepEqual(settings.position, { showFinished: true });
  assert.equal(settings.chartType, "heikin_ashi");
  assert.equal(settings.priceScale, "log");
  assert.equal(settings.compare[0]?.symbolKey, SYMBOL);
  assert.equal(settings.drawings.visible, false);
  assert.deepEqual(roundTrip(settings), settings);
});

test("settings without the new fields get their defaults", () => {
  const settings = parseChartSettings(
    JSON.stringify({ schemaVersion: 1, timeframe: 60 })
  );

  assert.deepEqual(settings.customTimeframes, []);
  assert.deepEqual(settings.hiddenTimeframes, []);
  assert.deepEqual(settings.favoriteChartTypes, []);
  assert.deepEqual(settings.chartStyles, CHART_SETTINGS_DF.chartStyles);
  assert.deepEqual(settings.scale, CHART_SETTINGS_DF.scale);
  assert.deepEqual(settings.timeScale, CHART_SETTINGS_DF.timeScale);
  assert.deepEqual(settings.statusLine, CHART_SETTINGS_DF.statusLine);
  assert.deepEqual(settings.symbol, { precision: "default" });
  assert.deepEqual(settings.canvas, CHART_SETTINGS_DF.canvas);
  assert.deepEqual(settings.display, CHART_SETTINGS_DF.display);
  assert.deepEqual(settings.alerts, { activeOnly: false });
  assert.deepEqual(settings.replay, { lastSession: null });
  assert.deepEqual(settings.drawings, CHART_SETTINGS_DF.drawings);
  assert.deepEqual(roundTrip(settings), settings);
});

test("the price-axis high and low labels start off and the in-pane marks stay on", () => {
  const settings = parseChartSettings(JSON.stringify({ timeframe: 60 }));

  assert.equal(settings.scale.labels.highLow, false);
  assert.equal(settings.scale.lines.highLow, false);
  assert.equal(settings.display.highLowMarks, true);
});

test("a chart without stored indicators starts with the Volume overlay; a stored empty list stays empty", () => {
  for (const text of [
    null,
    "not json",
    JSON.stringify({ timeframe: 60 }),
    JSON.stringify({ indicators: "VOL" }),
  ]) {
    const { indicators } = parseChartSettings(text);
    assert.deepEqual(indicators, [VOLUME_OVERLAY], String(text));
    assert.equal(indicators[0]?.paneOptions?.id, "candle_pane");
    assert.equal(indicators[0]?.pin, "none");
    assert.deepEqual(indicators[0]?.indicator.calcParams, []);
  }

  const empty = parseChartSettings(JSON.stringify({ indicators: [] }));
  assert.deepEqual(empty.indicators, []);
  assert.deepEqual(roundTrip(empty).indicators, []);

  const volume = parseChartSettings(
    JSON.stringify({ indicators: [VOLUME_OVERLAY] })
  );
  assert.deepEqual(volume.indicators, [VOLUME_OVERLAY]);
  assert.equal(volume.indicators[0]?.pin, "none");
  assert.deepEqual(roundTrip(volume).indicators, [VOLUME_OVERLAY]);
});

test("a version 1 document keeps its display fields", () => {
  const stored = JSON.stringify({
    ...CHART_SETTINGS_DF,
    favoriteTimeframes: [60, 3600],
    orderHistory: { show: false },
    chartType: "heikin_ashi",
    priceScale: "log",
    compare: [{ symbolKey: SYMBOL }],
    drawings: { visible: false },
  });

  const settings = parseChartSettings(stored);
  assert.deepEqual(settings.favoriteTimeframes, [60, 3600]);
  assert.deepEqual(settings.orderHistory, { show: false });
  assert.equal(settings.chartType, "heikin_ashi");
  assert.equal(settings.priceScale, "log");
  assert.deepEqual(settings.compare, [
    {
      symbolKey: SYMBOL,
      mode: "same_percent",
      visible: true,
      priceSource: "close",
    },
  ]);
  assert.deepEqual(settings.drawings, {
    ...CHART_SETTINGS_DF.drawings,
    visible: false,
  });
});

test("new values of the added fields are kept and unknown ones rejected", () => {
  const settings = parseChartSettings(
    JSON.stringify({
      favoriteChartTypes: ["bars", "sparkline", "bars", "line"],
      customTimeframes: [7200, 45, "60"],
      hiddenTimeframes: [180, 60, 60],
      timeScale: {
        dateFormat: "yyyy-MM-dd",
        hours: "12",
        timezone: "Mars/Base",
      },
      statusLine: { titleFormat: "ticker", backgroundOpacity: 140 },
      layout: { sidebar: "object_tree" },
      alerts: { activeOnly: true },
      symbol: { precision: 4 },
      replay: {
        lastSession: {
          symbolKey: SYMBOL,
          timeframe: 300,
          cursorTime: 1_700_000,
        },
      },
    })
  );

  assert.deepEqual(settings.favoriteChartTypes, ["bars", "line"]);
  // 45 s is a seconds interval: the chart has none.
  assert.deepEqual(settings.customTimeframes, [7200]);
  assert.deepEqual(settings.hiddenTimeframes, [60, 180]);
  assert.equal(settings.timeScale.dateFormat, "yyyy-MM-dd");
  assert.equal(settings.timeScale.hours, "12");
  assert.equal(settings.timeScale.timezone, "");
  assert.equal(settings.statusLine.titleFormat, "ticker");
  assert.equal(
    settings.statusLine.backgroundOpacity,
    CHART_SETTINGS_DF.statusLine.backgroundOpacity
  );
  assert.equal("layout" in settings, false);
  assert.equal(settings.alerts.activeOnly, true);
  assert.equal(settings.symbol.precision, 4);
  assert.deepEqual(settings.replay.lastSession, {
    symbolKey: SYMBOL,
    timeframe: 300,
    cursorTime: 1_700_000,
  });

  const rejected = parseChartSettings(
    JSON.stringify({
      timeScale: { dateFormat: "dd.MM.yyyy", hours: "13" },
      statusLine: { titleFormat: "symbol" },
      layout: { sidebar: "watchlist" },
      symbol: { precision: 11 },
      replay: {
        lastSession: { symbolKey: SYMBOL, timeframe: 0, cursorTime: 1 },
      },
    })
  );
  assert.deepEqual(rejected.timeScale, CHART_SETTINGS_DF.timeScale);
  assert.deepEqual(rejected.statusLine, CHART_SETTINGS_DF.statusLine);
  assert.equal("layout" in rejected, false);
  assert.deepEqual(rejected.symbol, CHART_SETTINGS_DF.symbol);
  assert.deepEqual(rejected.replay, CHART_SETTINGS_DF.replay);
});

test("invalid fields take their defaults", () => {
  const settings = parseChartSettings(
    JSON.stringify({
      schemaVersion: 1,
      timeframe: 1.5,
      orderBook: { show: "yes" },
      klinechart: { mode: "magnet" },
      chartType: "sparkline",
      priceScale: 2,
      compare: SYMBOL,
      drawings: { visible: "no" },
      hiddenTimeframes: "60",
    })
  );

  assert.equal(settings.timeframe, CHART_SETTINGS_DF.timeframe);
  assert.deepEqual(settings.orderBook, CHART_SETTINGS_DF.orderBook);
  assert.deepEqual(settings.klinechart, CHART_SETTINGS_DF.klinechart);
  assert.equal(settings.chartType, "candles");
  assert.equal(settings.priceScale, "linear");
  assert.deepEqual(settings.compare, []);
  assert.deepEqual(settings.drawings, CHART_SETTINGS_DF.drawings);
  assert.deepEqual(settings.hiddenTimeframes, []);
});

test("favorite timeframes keep positive whole numbers, deduplicated and sorted", () => {
  const settings = parseChartSettings(
    JSON.stringify({ favoriteTimeframes: [300, 60, "60", 60, -60, 1.5, 0] })
  );

  assert.deepEqual(settings.favoriteTimeframes, [60, 300]);
});

test("stored seconds intervals fall back: the timeframe to the default, the lists drop them", () => {
  const month = 2_628_003;
  const settings = parseChartSettings(
    JSON.stringify({
      timeframe: 15,
      favoriteTimeframes: [1, 60, month],
      customTimeframes: [45, 5_400],
      hiddenTimeframes: [10, 300],
      replay: {
        lastSession: { symbolKey: SYMBOL, timeframe: 30, cursorTime: 1_000 },
      },
    })
  );

  assert.equal(settings.timeframe, CHART_SETTINGS_DF.timeframe);
  assert.deepEqual(settings.favoriteTimeframes, [60, month]);
  assert.deepEqual(settings.customTimeframes, [5_400]);
  assert.deepEqual(settings.hiddenTimeframes, [300]);
  assert.equal(settings.replay.lastSession, null);
  // A month interval is no seconds interval: it stays.
  assert.equal(
    parseChartSettings(JSON.stringify({ timeframe: 3 * month })).timeframe,
    3 * month
  );
});

test("a stored Range chart type (removed) loads as candles and leaves the favourites", () => {
  const settings = parseChartSettings(
    JSON.stringify({
      chartType: "range",
      favoriteChartTypes: ["range", "kagi"],
      chartStyles: {
        range: { rangeTicks: 100, barStyle: "candles" },
        kagi: { reversal: { kind: "traditional", size: 2 } },
      },
    })
  );

  assert.equal(settings.chartType, "candles");
  assert.deepEqual(settings.favoriteChartTypes, ["kagi"]);
  assert.equal("range" in settings.chartStyles, false);
  assert.deepEqual(settings.chartStyles.kagi.reversal, {
    kind: "traditional",
    size: 2,
  });
});

test("invalid indicators are dropped and only stored indicator fields are kept", () => {
  const settings = parseChartSettings(
    JSON.stringify({
      indicators: [
        { indicator: { name: "EMA" }, isStack: true },
        { id: "NO_STACK", indicator: { name: "EMA" } },
        { id: "NO_NAME", indicator: { calcParams: [14] }, isStack: true },
        {
          id: "TEXT_PARAMS",
          indicator: { name: "EMA", calcParams: ["14"] },
          isStack: true,
        },
        {
          id: "NULL_PARAMS",
          indicator: { name: "EMA", calcParams: null },
          isStack: true,
        },
        {
          id: "BOLL_20_2",
          indicator: { name: "BOLL", calcParams: [20, 2], visible: "yes" },
          isStack: false,
          paneOptions: { id: 3, height: 120 },
          pin: "middle",
          zLevel: 1.5,
          visibility: 3,
        },
      ],
    })
  );

  assert.deepEqual(settings.indicators, [
    {
      id: "BOLL_20_2",
      indicator: { name: "BOLL", calcParams: [20, 2] },
      isStack: false,
    },
  ]);
});

test("an indicator keeps its pin, order, figure styles and visibility", () => {
  const style = {
    color: { kind: "palette", hex: "#2962ff", opacity: 0.8 },
    width: 2,
    lineStyle: "dashed",
    visible: true,
  };
  const settings = parseChartSettings(
    JSON.stringify({
      indicators: [
        {
          id: "MA_9",
          indicator: { name: "MA", calcParams: [9] },
          isStack: true,
          pin: "new_left",
          zLevel: -2,
          style: {
            ma1: style,
            ma2: { ...style, width: 7 },
            ma3: {
              ...style,
              color: { kind: "theme", token: "accent", opacity: 1 },
            },
          },
          // A stored `ranges` switch (the chart has no range intervals) is dropped.
          visibility: {
            minutes: { enabled: true, from: 5, to: 30 },
            ranges: false,
          },
        },
      ],
    })
  );

  const [indicator] = settings.indicators;
  assert.equal(indicator?.pin, "new_left");
  assert.equal(indicator?.zLevel, -2);
  assert.deepEqual(indicator?.style, { ma1: style });
  assert.deepEqual(indicator?.visibility?.minutes, {
    enabled: true,
    from: 5,
    to: 30,
  });
  assert.deepEqual(Object.keys(indicator?.visibility ?? {}), [
    "minutes",
    "hours",
    "days",
    "weeks",
    "months",
  ]);
  assert.equal(indicator?.visibility?.hours.enabled, true);
  assert.deepEqual(roundTrip(settings).indicators, settings.indicators);
});

test("unreadable or foreign documents give the defaults", () => {
  for (const text of [
    null,
    "",
    "{",
    "null",
    "[]",
    "42",
    JSON.stringify({ schemaVersion: 2, timeframe: 300 }),
  ]) {
    assert.deepEqual(parseChartSettings(text), CHART_SETTINGS_DF, String(text));
  }
});
