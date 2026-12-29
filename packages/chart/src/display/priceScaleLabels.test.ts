import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import type { ChartSettings, ChartSettingsScale } from "../types/client/chart";
import { CHART_SETTINGS_DF } from "../utils/chart";
import { DEFAULT_CHART_THEME } from "./chartTheme";
import { COUNTDOWN_UPDATE_MS } from "./countdown";
import {
  EMPTY_DISPLAY_REGISTRY,
  displayItem,
  displayRows,
  registerDisplayItem,
} from "./displayItems";
import {
  COUNTDOWN_TEXT,
  PRICE_LABEL_HEIGHT,
  SYMBOL_NAME_TEXT,
  clearOfFixedLabel,
  clearOfFixedLabels,
  formatAxisPrice,
  highLowOf,
  indicatorNameLevels,
  indicatorValueLabels,
  lastPriceLabel,
  noOverlappingLabels,
  overlayAxisFixedLabel,
  overlayAxisFixedLabels,
  paneAxisLabels,
  paneAxisLabelY,
  previousCloseBarsParams,
  previousDayClose,
  priceLabelBox,
  priceLevelColor,
  priceLevels,
  priceMarkExtendText,
  priceMarkStyles,
  registerPaneAxisLabel,
  separateLabels,
  separateLabelsAround,
  setNoOverlappingLabels,
  type FixedLabel,
  type LastPriceLabelChart,
  type LastPriceMarkSize,
  type OverlayAxisLabelChart,
  type PaneAxisLabelOverlay,
  type PriceMarkSpec,
  type ValueLabelIndicator,
} from "./priceScaleLabels";
import { DEFAULT_SCALE } from "./scaleSettings";

const THEME = { fontFamily: "Inter", foreground: "#d1d4dc" };

function spec(
  scale: ChartSettingsScale,
  fields: Partial<PriceMarkSpec> = {}
): PriceMarkSpec {
  return {
    labels: scale.labels,
    lines: scale.lines,
    axisVisible: scale.visible,
    countdownAvailable: true,
    forecast: false,
    theme: THEME,
    ...fields,
  };
}

function withLabels(
  labels: Partial<ChartSettingsScale["labels"]>
): ChartSettingsScale {
  return { ...DEFAULT_SCALE, labels: { ...DEFAULT_SCALE.labels, ...labels } };
}

test("the price marks show the last price label and line, the countdown and value labels", () => {
  const styles = priceMarkStyles(spec(DEFAULT_SCALE));
  const mark = styles.candle?.priceMark;
  assert.equal(mark?.show, true);
  // klinecharts' own in-pane high and low marks stay off: the main series draws them.
  assert.equal(mark?.high?.show, false);
  assert.equal(mark?.low?.show, false);
  assert.equal(mark?.last?.show, true);
  assert.equal(mark?.last?.text?.show, true);
  assert.equal(mark?.last?.line?.show, true);
  const texts = mark?.last?.extendTexts ?? [];
  // `setStyles` merges arrays entry by entry: both entries come with every field.
  assert.equal(texts.length, 2);
  assert.equal(texts[SYMBOL_NAME_TEXT]?.position, "above_price");
  assert.equal(texts[SYMBOL_NAME_TEXT]?.show, false);
  assert.equal(texts[COUNTDOWN_TEXT]?.position, "below_price");
  assert.equal(texts[COUNTDOWN_TEXT]?.show, true);
  assert.equal(texts[COUNTDOWN_TEXT]?.updateInterval, COUNTDOWN_UPDATE_MS);
  assert.equal(texts[COUNTDOWN_TEXT]?.family, "Inter");
  assert.equal(
    Object.keys(texts[SYMBOL_NAME_TEXT] ?? {}).length,
    Object.keys(texts[COUNTDOWN_TEXT] ?? {}).length
  );
  assert.equal(styles.indicator?.lastValueMark?.show, true);
  assert.equal(styles.indicator?.lastValueMark?.text?.show, true);
  assert.equal(styles.yAxis?.show, true);
});

test("each label and line setting switches its part of the marks", () => {
  const off = priceMarkStyles(
    spec({
      ...withLabels({
        lastPrice: false,
        indicatorValues: false,
        symbolName: true,
      }),
      lines: { ...DEFAULT_SCALE.lines, price: false },
    })
  );
  const last = off.candle?.priceMark?.last;
  assert.equal(last?.show, false);
  assert.equal(last?.text?.show, false);
  assert.equal(last?.line?.show, false);
  assert.equal(last?.extendTexts?.[SYMBOL_NAME_TEXT]?.show, true);
  assert.equal(off.indicator?.lastValueMark?.show, false);

  // The line alone keeps the mark with its text hidden.
  const lineOnly = priceMarkStyles(spec(withLabels({ lastPrice: false })));
  assert.equal(lineOnly.candle?.priceMark?.last?.show, true);
  assert.equal(lineOnly.candle?.priceMark?.last?.text?.show, false);

  // No countdown where the chart cannot show it, and no timer for it.
  const noCountdown = priceMarkStyles(
    spec(DEFAULT_SCALE, { countdownAvailable: false })
  );
  const countdown =
    noCountdown.candle?.priceMark?.last?.extendTexts?.[COUNTDOWN_TEXT];
  assert.equal(countdown?.show, false);
  assert.equal(countdown?.updateInterval, 0);
});

test("the last price mark is off while forecast candles are in the data; value labels stay", () => {
  const forecast = priceMarkStyles(spec(DEFAULT_SCALE, { forecast: true }));
  assert.equal(forecast.candle?.priceMark?.last?.show, false);
  assert.equal(forecast.indicator?.lastValueMark?.show, true);
  assert.equal(forecast.yAxis?.show, true);
  // Clear or Exit: the mark is back.
  const real = priceMarkStyles(spec(DEFAULT_SCALE, { forecast: false }));
  assert.equal(real.candle?.priceMark?.last?.show, true);
});

test("the Display row Y-axis hides and shows the price axis", () => {
  const item = displayItem("y_axis");
  assert.ok(item.kind === "toggle");
  const settings: ChartSettings = {
    ...CHART_SETTINGS_DF,
    scale: DEFAULT_SCALE,
  };
  assert.equal(item.read(settings), true);
  const hidden: ChartSettings = { ...settings, ...item.write(settings, false) };
  assert.equal(hidden.scale.visible, false);
  assert.equal(item.read(hidden), false);
  assert.equal(priceMarkStyles(spec(hidden.scale)).yAxis?.show, false);
  const shown: ChartSettings = { ...hidden, ...item.write(hidden, true) };
  assert.equal(priceMarkStyles(spec(shown.scale)).yAxis?.show, true);
});

test("the price levels layer adds the Countdown and Y-axis rows, Countdown with its reason", () => {
  const settings: ChartSettings = {
    ...CHART_SETTINGS_DF,
    scale: DEFAULT_SCALE,
  };
  let registry = registerDisplayItem(
    EMPTY_DISPLAY_REGISTRY,
    "countdown",
    "levels",
    {
      disabledReason: "Not shown on monthly intervals",
      disabledOptions: [],
    }
  );
  registry = registerDisplayItem(registry, "y_axis", "levels", {
    disabledReason: null,
    disabledOptions: [],
  });
  const rows = displayRows(registry, settings);
  assert.deepEqual(
    rows.map((row) => [row.item.id, row.disabledReason]),
    [
      ["countdown", "Not shown on monthly intervals"],
      ["y_axis", null],
    ]
  );
  const countdown = displayItem("countdown");
  assert.ok(countdown.kind === "toggle");
  const off: ChartSettings = {
    ...settings,
    ...countdown.write(settings, false),
  };
  assert.equal(off.scale.labels.countdown, false);
  assert.equal(
    priceMarkStyles(spec(off.scale)).candle?.priceMark?.last?.extendTexts?.[
      COUNTDOWN_TEXT
    ]?.show,
    false
  );
});

test("the symbol name sits above the last price and the countdown under it", () => {
  const now = Date.UTC(2026, 11, 23, 14, 0, 30);
  const format = priceMarkExtendText({
    symbolName: () => "BTCUSDT",
    countdownTimeframe: 60,
    live: false,
    now: () => now,
  });
  const data: KLineData = {
    timestamp: Date.UTC(2026, 11, 23, 14, 0, 0),
    open: 1,
    high: 1,
    low: 1,
    close: 1,
  };
  assert.equal(
    format({ type: "last_price", data, index: SYMBOL_NAME_TEXT }),
    "BTCUSDT"
  );
  assert.equal(
    format({ type: "last_price", data, index: COUNTDOWN_TEXT }),
    "00:30"
  );
  assert.equal(format({ type: "last_price", data, index: 2 }), "");
  const off = priceMarkExtendText({
    symbolName: () => null,
    countdownTimeframe: null,
    live: true,
    now: () => now,
  });
  assert.equal(off({ type: "last_price", data, index: SYMBOL_NAME_TEXT }), "");
  assert.equal(off({ type: "last_price", data, index: COUNTDOWN_TEXT }), "");
});

test("a live chart's countdown goes on after the last bar has closed, a replay's does not", () => {
  // Two minutes and 11 seconds after the last 1m bar opened, with no trade since (00096).
  const now = Date.UTC(2026, 11, 23, 14, 2, 11);
  const data: KLineData = {
    timestamp: Date.UTC(2026, 11, 23, 14, 0, 0),
    open: 1,
    high: 1,
    low: 1,
    close: 1,
  };
  const live = priceMarkExtendText({
    symbolName: () => null,
    countdownTimeframe: 60,
    live: true,
    now: () => now,
  });
  assert.equal(
    live({ type: "last_price", data, index: COUNTDOWN_TEXT }),
    "00:49"
  );
  const history = priceMarkExtendText({
    symbolName: () => null,
    countdownTimeframe: 60,
    live: false,
    now: () => now,
  });
  assert.equal(
    history({ type: "last_price", data, index: COUNTDOWN_TEXT }),
    ""
  );
});

function bar(
  timestamp: number,
  low: number,
  high: number,
  close = high
): KLineData {
  return { timestamp, open: low, high, low, close };
}

test("high and low come from the visible bars, raw prices on Heikin Ashi bars", () => {
  assert.deepEqual(highLowOf([bar(0, 10, 20), bar(1, 8, 15), bar(2, 12, 25)]), {
    high: 25,
    low: 8,
  });
  const heikinAshi: KLineData = { ...bar(3, 11, 19), rawHigh: 30, rawLow: 5 };
  assert.deepEqual(highLowOf([bar(0, 10, 20), heikinAshi]), {
    high: 30,
    low: 5,
  });
  assert.equal(highLowOf([]), null);
});

test("the previous day close is the last day that closed", () => {
  const day = 86_400_000;
  const today = Date.UTC(2026, 11, 23);
  const bars = [
    { time: today - 2 * day, close: 98 },
    { time: today - day, close: 101.5 },
    { time: today, close: 104 },
  ];
  assert.equal(previousDayClose(bars, today + 5 * 3_600_000), 101.5);
  // Exactly at midnight yesterday's bar has closed.
  assert.equal(previousDayClose(bars, today), 101.5);
  assert.equal(previousDayClose(bars, today - 1), 98);
  assert.equal(previousDayClose([], today), null);
});

test("the previous day close asks for the last days by time range", () => {
  const day = 86_400_000;
  const hour = 3_600_000;
  const today = Date.UTC(2026, 11, 24);
  const params = previousCloseBarsParams(today + 12 * hour);
  // A range, not only a count: a source answering with its newest stored days (Dec 16)
  // cannot pass them off as yesterday.
  assert.deepEqual(params, {
    timeStart: today - 2 * day,
    timeEnd: today + day,
    timeframe: 86_400,
    limit: 3,
  });
  // The same request all day, a new one on the next day.
  assert.deepEqual(previousCloseBarsParams(today), params);
  assert.deepEqual(previousCloseBarsParams(today + day - 1), params);
  assert.equal(previousCloseBarsParams(today + day).timeStart, today - day);

  const inRange = (bars: { time: number; close: number }[]) =>
    bars.filter(
      (bar) => bar.time >= params.timeStart && bar.time < params.timeEnd
    );
  // Days from 00:00 UTC: yesterday closed at 0.0072.
  const utcDays = [
    { time: today - 8 * day, close: 0.012354 },
    { time: today - 2 * day, close: 0.0075 },
    { time: today - day, close: 0.0072 },
    { time: today, close: 0.00721 },
  ];
  assert.equal(previousDayClose(inRange(utcDays), today + 12 * hour), 0.0072);
  // Days from 16:00 UTC: at 12:00 the last closed day opened two days ago at 16:00.
  const offsetDays = [
    { time: today - 2 * day + 16 * hour, close: 0.0073 },
    { time: today - day + 16 * hour, close: 0.0072 },
  ];
  assert.equal(
    previousDayClose(inRange(offsetDays), today + 12 * hour),
    0.0073
  );
  assert.equal(
    previousDayClose(inRange(offsetDays), today + 17 * hour),
    0.0072
  );
});

test("the levels follow the Labels and Lines settings", () => {
  const labels = {
    ...DEFAULT_SCALE.labels,
    prevDayClose: true,
    bidAsk: true,
    indicatorNames: true,
  };
  const lines = { ...DEFAULT_SCALE.lines, highLow: true };
  const levels = priceLevels({
    labels,
    lines,
    visibleBars: [bar(0, 90, 110), bar(1, 95, 120)],
    previousClose: 101,
    bid: 100.5,
    ask: null,
    indicators: [{ id: "ma", name: "MA", value: 99, color: "#2962ff" }],
  });
  assert.deepEqual(
    levels.map(({ id, price, label, line, text, color }) => ({
      id,
      price,
      label,
      line,
      text,
      color,
    })),
    [
      {
        id: "previous_close",
        price: 101,
        label: true,
        line: false,
        text: "",
        color: null,
      },
      {
        id: "high",
        price: 120,
        label: false,
        line: true,
        text: "",
        color: null,
      },
      { id: "low", price: 90, label: false, line: true, text: "", color: null },
      {
        id: "bid",
        price: 100.5,
        label: true,
        line: false,
        text: "",
        color: null,
      },
      {
        id: "indicator_ma",
        price: 99,
        label: true,
        line: false,
        text: "MA",
        color: "#2962ff",
      },
    ]
  );
  assert.deepEqual(
    priceLevels({
      labels: DEFAULT_SCALE.labels,
      lines: DEFAULT_SCALE.lines,
      visibleBars: [bar(0, 90, 110)],
      previousClose: 101,
      bid: 100,
      ask: 101,
      indicators: [{ id: "ma", name: "MA", value: 99, color: "#2962ff" }],
    }),
    []
  );
  assert.equal(
    priceLevelColor("bid", DEFAULT_CHART_THEME),
    DEFAULT_CHART_THEME.long
  );
  assert.equal(
    priceLevelColor("ask", DEFAULT_CHART_THEME),
    DEFAULT_CHART_THEME.short
  );
  assert.equal(
    priceLevelColor("previous_close", DEFAULT_CHART_THEME),
    DEFAULT_CHART_THEME.primary
  );
});

test("an indicator name goes beside klinecharts' value label while value labels are on", () => {
  const places = (indicatorValues: boolean) =>
    priceLevels({
      labels: {
        ...DEFAULT_SCALE.labels,
        prevDayClose: true,
        indicatorNames: true,
        indicatorValues,
      },
      lines: DEFAULT_SCALE.lines,
      visibleBars: [bar(0, 90, 110)],
      previousClose: 101,
      bid: null,
      ask: null,
      indicators: [{ id: "ma", name: "SMA", value: 99, color: "#2962ff" }],
    }).map(({ id, place }) => ({ id, place }));
  // On: the value label sits on the axis at the SMA's pixel; the name goes next to it.
  assert.deepEqual(places(true), [
    { id: "previous_close", place: "axis" },
    { id: "indicator_ma", place: "beside_axis" },
  ]);
  // Off: the name label is the only label at that pixel and stays on the axis.
  assert.deepEqual(places(false), [
    { id: "previous_close", place: "axis" },
    { id: "indicator_ma", place: "axis" },
  ]);
});

test("a name label on the axis covers the whole axis, its text where it starts", () => {
  // "SMA" (22 px) on a 72 px axis right of the pane: the box spans the axis, so no digit of the
  // tick label on its row shows next to it; the text starts 4 px from the pane.
  assert.deepEqual(priceLabelBox(22, 72, "left"), {
    width: 72,
    paddingLeft: 4,
    paddingRight: 46,
  });
  // On an axis left of the pane the label is drawn from the right edge; the text ends there.
  assert.deepEqual(priceLabelBox(22, 72, "right"), {
    width: 72,
    paddingLeft: 46,
    paddingRight: 4,
  });
  // A name wider than the axis keeps its own width; a price label keeps the width of its text.
  assert.deepEqual(priceLabelBox(90, 72, "left"), {
    width: 98,
    paddingLeft: 4,
    paddingRight: 4,
  });
  assert.deepEqual(priceLabelBox(52, 0, "left"), {
    width: 60,
    paddingLeft: 4,
    paddingRight: 4,
  });
});

test("an indicator in a pane of its own gets its name label, without the symbol's levels", () => {
  const rsi = { id: "rsi", name: "RSI", value: 49.49, color: "#ff9800" };
  const levels = (labels: ChartSettingsScale["labels"]) =>
    indicatorNameLevels(labels, [rsi]).map(
      ({ id, kind, price, text, label, line, color, place }) => ({
        id,
        kind,
        price,
        text,
        label,
        line,
        color,
        place,
      })
    );
  const named = {
    ...DEFAULT_SCALE.labels,
    prevDayClose: true,
    highLow: true,
    bidAsk: true,
    indicatorNames: true,
  };
  const name = {
    id: "indicator_rsi",
    kind: "indicator",
    price: 49.49,
    text: "RSI",
    label: true,
    line: false,
    color: "#ff9800",
  };
  // Value labels on: "RSI" beside klinecharts' "49.49" on the pane's axis.
  assert.deepEqual(levels({ ...named, indicatorValues: true }), [
    { ...name, place: "beside_axis" },
  ]);
  assert.deepEqual(levels({ ...named, indicatorValues: false }), [
    { ...name, place: "axis" },
  ]);
  // Name labels off: nothing.
  assert.deepEqual(levels({ ...named, indicatorNames: false }), []);
  // The price pane's indicator names are the same levels.
  assert.deepEqual(
    priceLevels({
      labels: named,
      lines: DEFAULT_SCALE.lines,
      visibleBars: [],
      previousClose: null,
      bid: null,
      ask: null,
      indicators: [rsi],
    }),
    indicatorNameLevels(named, [rsi])
  );
});

test("No overlapping labels moves the labels apart in their order and keeps them inside", () => {
  const h = PRICE_LABEL_HEIGHT;
  const slot = (y: number) => ({ y, height: h });
  // Apart already: they stay.
  assert.deepEqual(separateLabels([slot(50), slot(200)], 400), [50, 200]);
  // Two on one price: the second moves under the first.
  assert.deepEqual(separateLabels([slot(100), slot(100)], 400), [100, 100 + h]);
  // The input order is kept in the result; the lower one moves down.
  assert.deepEqual(separateLabels([slot(105), slot(100)], 400), [100 + h, 100]);
  // At the bottom edge the labels go up, all inside the axis.
  const bottom = separateLabels([slot(395), slot(398)], 400);
  assert.deepEqual(bottom, [400 - h / 2 - h, 400 - h / 2]);
  const top = separateLabels([slot(0)], 400);
  assert.deepEqual(top, [h / 2]);
});

test("No overlapping labels moves the labels around the last price label, which stays", () => {
  const h = PRICE_LABEL_HEIGHT;
  const slot = (y: number) => ({ y, height: h });
  // The last price at 200 with the countdown under it.
  const last = { y: 200, top: 190, bottom: 225 };
  // A label above the last price goes above its label, one under it goes under the countdown.
  assert.deepEqual(separateLabels([slot(197), slot(203)], 400, last), [
    190 - h / 2,
    225 + h / 2,
  ]);
  // On the last price itself: the high stays above it, any other label goes under it.
  assert.deepEqual(
    separateLabels([{ ...slot(200), onFixed: "above" }, slot(200)], 400, last),
    [190 - h / 2, 225 + h / 2]
  );
  // Labels away from it stay where they are.
  assert.deepEqual(separateLabels([slot(50), slot(350)], 400, last), [50, 350]);
  // No room above the last price label at the top edge: the label goes under it.
  const nearTop = { y: 20, top: 10, bottom: 30 };
  assert.deepEqual(separateLabels([slot(15)], 400, nearTop), [30 + h / 2]);
  // No room on either side: the labels are only moved apart from each other.
  const crowded = { y: 30, top: 20, bottom: 40 };
  assert.deepEqual(
    separateLabels([slot(30), slot(30), slot(30)], 60, crowded),
    [h / 2, h / 2 + h, h / 2 + 2 * h]
  );
  // Labels above the axis go down from its top edge one under the other.
  assert.deepEqual(separateLabels([slot(-50), slot(5)], 400), [
    h / 2,
    h / 2 + h,
  ]);
});

test("the last price label covers its price, the symbol name above it and the countdown under it", () => {
  const priceMark = (show: boolean): LastPriceMarkSize => ({
    show: true,
    last: {
      show: true,
      text: { show, size: 12, paddingTop: 4, paddingBottom: 4 },
      extendTexts: [
        {
          show: true,
          position: "above_price",
          size: 11,
          paddingTop: 2,
          paddingBottom: 2,
        },
        {
          show: true,
          position: "below_price",
          size: 11,
          paddingTop: 2,
          paddingBottom: 2,
        },
      ],
    },
  });
  const countdownOnly = (index: number) =>
    index === COUNTDOWN_TEXT ? "00:28" : "";
  // Drawn at the rounded pixel; the countdown adds 15 px under the 20 px label.
  assert.deepEqual(lastPriceLabel(priceMark(true), 200.4, 400, countdownOnly), {
    y: 200.4,
    top: 190,
    bottom: 225,
  });
  // The symbol name adds 15 px above it.
  assert.deepEqual(
    lastPriceLabel(priceMark(true), 200, 400, () => "ACT"),
    { y: 200, top: 175, bottom: 225 }
  );
  // A close above the view is drawn 5% under the top edge; its price keeps its own pixel.
  assert.deepEqual(
    lastPriceLabel(priceMark(true), -30, 400, () => ""),
    {
      y: -30,
      top: 10,
      bottom: 30,
    }
  );
  // Symbol last price label off: nothing on the axis.
  assert.equal(
    lastPriceLabel(priceMark(false), 200, 400, () => ""),
    null
  );
});

test("a label placed on its own moves off the last price label to the side of its price", () => {
  const h = PRICE_LABEL_HEIGHT;
  const slot = (y: number) => ({ y, height: h });
  // The last price at 200 with the countdown under it.
  const last = { y: 200, top: 190, bottom: 225 };
  // Above the last price: right above its label; under it: right under the countdown.
  assert.equal(clearOfFixedLabel(slot(197), 400, last), 190 - h / 2);
  assert.equal(clearOfFixedLabel(slot(203), 400, last), 225 + h / 2);
  // On the last price itself: under it, or above it when asked.
  assert.equal(clearOfFixedLabel(slot(200), 400, last), 225 + h / 2);
  assert.equal(
    clearOfFixedLabel({ ...slot(200), onFixed: "above" }, 400, last),
    190 - h / 2
  );
  // A label that only touches it, or is away from it, stays; also outside the axis.
  assert.equal(clearOfFixedLabel(slot(180), 400, last), 180);
  assert.equal(clearOfFixedLabel(slot(235), 400, last), 235);
  assert.equal(clearOfFixedLabel(slot(-50), 400, last), -50);
  // Nothing to keep clear of: it stays.
  assert.equal(clearOfFixedLabel(slot(200), 400, null), 200);
  // No room above it at the top edge: under it; no room under it at the bottom: above it.
  const nearTop = { y: 20, top: 10, bottom: 30 };
  assert.equal(clearOfFixedLabel(slot(15), 400, nearTop), 30 + h / 2);
  const nearBottom = { y: 390, top: 380, bottom: 400 };
  assert.equal(clearOfFixedLabel(slot(395), 400, nearBottom), 380 - h / 2);
  // No room on either side: it stays.
  assert.equal(
    clearOfFixedLabel(slot(20), 40, { y: 20, top: 5, bottom: 35 }),
    20
  );
});

test("an overlay's price label keeps clear of the last price only in the price pane, with No overlapping labels on", () => {
  const priceMark: LastPriceMarkSize = {
    show: true,
    last: {
      show: true,
      text: { show: true, size: 12, paddingTop: 4, paddingBottom: 4 },
      extendTexts: [
        {
          show: true,
          position: "below_price",
          size: 11,
          paddingTop: 2,
          paddingBottom: 2,
        },
      ],
    },
  };
  const bars: KLineData[] = [
    { timestamp: 0, open: 190, high: 210, low: 185, close: 200 },
  ];
  const chartWith = (data: KLineData[]): LastPriceLabelChart => ({
    getDataList: () => data,
    getStyles: () => ({ candle: { priceMark } }),
    getFormatter: () => ({ formatExtendText: () => "00:28" }),
  });
  const chart = chartWith(bars);
  const priceAxis = {
    isInCandle: () => true,
    convertToPixel: (v: number) => v,
  };
  const bounding = { height: 400 };
  // The price pane: the last price label at 200 with the countdown under it.
  const last = { y: 200, top: 190, bottom: 225 };
  assert.equal(noOverlappingLabels(chart), true);
  assert.deepEqual(
    overlayAxisFixedLabel({ chart, yAxis: priceAxis, bounding }),
    last
  );
  // Another pane has no last price label; neither has an overlay without an axis.
  const paneAxis = { ...priceAxis, isInCandle: () => false };
  assert.equal(
    overlayAxisFixedLabel({ chart, yAxis: paneAxis, bounding }),
    null
  );
  assert.equal(overlayAxisFixedLabel({ chart, yAxis: null, bounding }), null);
  // No overlapping labels off: the labels stay where they are.
  setNoOverlappingLabels(chart, false);
  assert.equal(noOverlappingLabels(chart), false);
  assert.equal(
    overlayAxisFixedLabel({ chart, yAxis: priceAxis, bounding }),
    null
  );
  setNoOverlappingLabels(chart, true);
  assert.deepEqual(
    overlayAxisFixedLabel({ chart, yAxis: priceAxis, bounding }),
    last
  );
  // No bars yet: no last price label.
  assert.equal(
    overlayAxisFixedLabel({ chart: chartWith([]), yAxis: priceAxis, bounding }),
    null
  );
});

test("a label placed on its own keeps clear of several fixed labels, also when they cover each other", () => {
  const h = PRICE_LABEL_HEIGHT;
  const slot = (y: number) => ({ y, height: h });
  // Two value labels that cover each other.
  const a = { y: 100, top: 90, bottom: 110 };
  const b = { y: 112, top: 102, bottom: 122 };
  // It goes to the side of the nearest one's price, past both.
  assert.equal(clearOfFixedLabels(slot(104), 400, [a, b]), 122 + h / 2);
  assert.equal(clearOfFixedLabels(slot(96), 400, [a, b]), 90 - h / 2);
  assert.equal(clearOfFixedLabels(slot(108), 400, [a, b]), 90 - h / 2);
  assert.equal(clearOfFixedLabels(slot(116), 400, [a, b]), 122 + h / 2);
  // Moved off one, it would cover the next one (2 px apart): it goes past that one too.
  const c = { y: 200, top: 190, bottom: 210 };
  const d = { y: 222, top: 212, bottom: 232 };
  assert.equal(clearOfFixedLabels(slot(202), 400, [c, d]), 232 + h / 2);
  // No room under them at the bottom edge: above them.
  assert.equal(clearOfFixedLabels(slot(202), 250, [c, d]), 190 - h / 2);
  // Covering none, or none to keep clear of: it stays.
  assert.equal(clearOfFixedLabels(slot(300), 400, [a, b, c, d]), 300);
  assert.equal(clearOfFixedLabels(slot(100), 400, []), 100);
});

test("labels placed together keep apart from each other and off the fixed labels, in their order", () => {
  const h = PRICE_LABEL_HEIGHT;
  const slot = (y: number) => ({ y, height: h });
  // The last price at 200 with the countdown under it.
  const last = { y: 200, top: 190, bottom: 225 };
  // Two lines 3 px apart under the last price: right under the countdown, the next one
  // right under that label.
  assert.deepEqual(separateLabelsAround([slot(212), slot(215)], 400, [last]), [
    225 + h / 2,
    225 + h / 2 + h,
  ]);
  // The input order is kept in the result.
  assert.deepEqual(separateLabelsAround([slot(215), slot(212)], 400, [last]), [
    225 + h / 2 + h,
    225 + h / 2,
  ]);
  // Two lines above it: the lower one right above the last price label, the upper one above.
  assert.deepEqual(separateLabelsAround([slot(185), slot(188)], 400, [last]), [
    190 - h / 2 - h,
    190 - h / 2,
  ]);
  // One above and one under it.
  assert.deepEqual(separateLabelsAround([slot(197), slot(203)], 400, [last]), [
    190 - h / 2,
    225 + h / 2,
  ]);
  // Two lines on one price away from the fixed labels: the second goes under the first.
  assert.deepEqual(separateLabelsAround([slot(100), slot(100)], 400, [last]), [
    100,
    100 + h,
  ]);
  assert.deepEqual(separateLabelsAround([slot(100), slot(103)], 400, []), [
    100,
    100 + h,
  ]);
  // Apart from each other and from the fixed labels: they stay.
  assert.deepEqual(
    separateLabelsAround([slot(50), slot(300)], 400, [last]),
    [50, 300]
  );
  // A line out of view keeps its label out of view; one over the top edge stays there.
  assert.deepEqual(
    separateLabelsAround([slot(-50), slot(450)], 400, [last]),
    [-50, 450]
  );
  assert.deepEqual(separateLabelsAround([slot(3)], 400, []), [3]);
  // A value label 5 px under the countdown: no room between them, both go past it.
  const value = { y: 240, top: 230, bottom: 250 };
  assert.deepEqual(
    separateLabelsAround([slot(212), slot(215)], 400, [last, value]),
    [250 + h / 2, 250 + h / 2 + h]
  );
  // No room for both under the countdown at the bottom edge: the upper one goes above.
  assert.deepEqual(separateLabelsAround([slot(230), slot(232)], 260, [last]), [
    190 - h / 2,
    225 + h / 2,
  ]);
  // No room on either side: the labels are only moved apart from each other.
  const crowded = { y: 30, top: 20, bottom: 40 };
  assert.deepEqual(
    separateLabelsAround([slot(30), slot(30), slot(30)], 60, [crowded]),
    [h / 2, h / 2 + h, h / 2 + 2 * h]
  );
});

test("one label placed together with no other moves as a label placed on its own", () => {
  const h = PRICE_LABEL_HEIGHT;
  const slot = (y: number) => ({ y, height: h });
  const alone = (y: number, height: number, fixed: FixedLabel[]) =>
    separateLabelsAround([slot(y)], height, fixed)[0];
  const last = { y: 200, top: 190, bottom: 225 };
  const nearTop = { y: 20, top: 10, bottom: 30 };
  const nearBottom = { y: 390, top: 380, bottom: 400 };
  const a = { y: 100, top: 90, bottom: 110 };
  const b = { y: 112, top: 102, bottom: 122 };
  const c = { y: 200, top: 190, bottom: 210 };
  const d = { y: 222, top: 212, bottom: 232 };
  const cases: [number, number, FixedLabel[]][] = [
    [197, 400, [last]],
    [203, 400, [last]],
    [200, 400, [last]],
    [180, 400, [last]],
    [235, 400, [last]],
    [-50, 400, [last]],
    [15, 400, [nearTop]],
    [395, 400, [nearBottom]],
    [20, 40, [{ y: 20, top: 5, bottom: 35 }]],
    [104, 400, [a, b]],
    [96, 400, [a, b]],
    [108, 400, [a, b]],
    [116, 400, [a, b]],
    [202, 400, [c, d]],
    [202, 250, [c, d]],
    [300, 400, [a, b, c, d]],
    [100, 400, []],
  ];
  cases.forEach(([y, height, fixed]) => {
    assert.equal(
      alone(y, height, fixed),
      clearOfFixedLabels(slot(y), height, fixed),
      `a label at ${y} on an axis ${height} high`
    );
  });
  // On the last price itself, above it when asked.
  assert.deepEqual(
    separateLabelsAround([{ ...slot(200), onFixed: "above" }], 400, [last]),
    [190 - h / 2]
  );
});

test("a label that keeps its side stays on the side of the last price label it took while the last price moves back and forth over its price", () => {
  registerPaneAxisLabel("kept-side-line", (_overlay, y) => y, true);
  const h = PRICE_LABEL_HEIGHT;
  const pane = "candle_pane";
  const overlays: PaneAxisLabelOverlay[] = [
    {
      id: "order",
      name: "kept-side-line",
      paneId: pane,
      visible: true,
      points: [{ timestamp: 1, value: 1 }],
      extendData: {},
    },
  ];
  const chart = { getOverlays: () => overlays };
  /** The centre of the line's label at 200 with the last price label (and countdown) at `y`. */
  const centre = (y: number) =>
    paneAxisLabelY(
      200,
      400,
      [{ y, top: y - 10, bottom: y + 25 }],
      paneAxisLabels({
        chart,
        overlay: { id: "order", paneId: pane },
        yAxis: { convertToPixel: () => 200 },
        bounding: { height: 400 },
      })
    );
  // The last price 3 px under the line's price: its label goes right above the last price label.
  assert.equal(centre(203), 193 - h / 2);
  // The last price moves back and forth over the line's price: the label stays above it.
  for (const y of [197, 203, 199, 196, 204, 190]) {
    assert.equal(centre(y), y - 10 - h / 2, String(y));
  }
  // The last price label leaves its row: the label is back on its line. Then it goes to the side
  // of its price again.
  assert.equal(centre(300), 200);
  assert.equal(centre(197), 197 + 25 + h / 2);
});

test("klinecharts' indicator value labels: one per figure with a type and a number at the bar, of the visible indicators on the axis", () => {
  const mark = {
    show: true,
    text: { size: 12, paddingTop: 4, paddingBottom: 4 },
  };
  // Values are pixels here; the label is drawn where `convertToNicePixel` puts it.
  const axis = {
    id: "pane_axis",
    convertToPixel: (value: number) => value,
    convertToNicePixel: (value: number) =>
      Math.round(Math.max(20, Math.min(value, 392))),
  };
  const indicators: ValueLabelIndicator<Record<string, number>>[] = [
    {
      yAxisId: "pane_axis",
      visible: true,
      figures: [
        { key: "macd", title: "MACD: ", type: "line" },
        { key: "signal", type: "line" },
        // No type: klinecharts draws neither the figure nor its value label.
        { key: "high" },
        { key: "missing", type: "line" },
      ],
      result: [
        { macd: 1, signal: 2, high: 3 },
        { macd: 100.4, signal: 10, high: 300 },
      ],
    },
    // Hidden, or on another axis: no labels on this axis.
    {
      yAxisId: "pane_axis",
      visible: false,
      figures: [{ key: "value", type: "line" }],
      result: [{ value: 1 }, { value: 200 }],
    },
    {
      yAxisId: "other_axis",
      visible: true,
      figures: [{ key: "value", type: "line" }],
      result: [{ value: 1 }, { value: 200 }],
    },
  ];
  assert.deepEqual(indicatorValueLabels(mark, indicators, axis, 1), [
    { y: 100.4, top: 90, bottom: 110 },
    // A value near the top edge is drawn lower; its price keeps its own pixel.
    { y: 10, top: 10, bottom: 30 },
  ]);
  // No row at the bar (no bars yet): none.
  assert.deepEqual(indicatorValueLabels(mark, indicators, axis, -1), []);
  // Value labels off: none.
  assert.deepEqual(
    indicatorValueLabels({ ...mark, show: false }, indicators, axis, 1),
    []
  );
});

test("an overlay's axis label keeps clear of the last price in the price pane and of the indicator value labels on its axis in every pane", () => {
  const priceMark: LastPriceMarkSize = {
    show: true,
    last: {
      show: true,
      text: { show: true, size: 12, paddingTop: 4, paddingBottom: 4 },
      extendTexts: [
        {
          show: true,
          position: "below_price",
          size: 11,
          paddingTop: 2,
          paddingBottom: 2,
        },
      ],
    },
  };
  const lastValueMark = {
    show: true,
    text: { size: 12, paddingTop: 4, paddingBottom: 4 },
  };
  const bars: KLineData[] = [
    { timestamp: 0, open: 190, high: 210, low: 185, close: 200 },
  ];
  // One indicator in each pane: an average at 150 in the price pane, an oscillator at 46.
  const chart: OverlayAxisLabelChart = {
    getDataList: () => bars,
    getStyles: () => ({ candle: { priceMark }, indicator: { lastValueMark } }),
    getFormatter: () => ({ formatExtendText: () => "00:28" }),
    getIndicators: ({ paneId }) => [
      {
        yAxisId: paneId === "candle_pane" ? "price_axis" : "oscillator_axis",
        visible: true,
        figures: [{ key: "value", type: "line" }],
        result: [{ value: paneId === "candle_pane" ? 150 : 46 }],
      },
    ],
  };
  const priceAxis = {
    id: "price_axis",
    isInCandle: () => true,
    convertToPixel: (value: number) => value,
    convertToNicePixel: (value: number) => Math.round(value),
  };
  const paneAxis = {
    ...priceAxis,
    id: "oscillator_axis",
    isInCandle: () => false,
  };
  const bounding = { height: 400 };
  const inPane = (paneId: string) => ({ paneId });
  // The price pane: the last price label (countdown under it) and the average's value label.
  assert.deepEqual(
    overlayAxisFixedLabels({
      chart,
      overlay: inPane("candle_pane"),
      yAxis: priceAxis,
      bounding,
    }),
    [
      { y: 200, top: 190, bottom: 225 },
      { y: 150, top: 140, bottom: 160 },
    ]
  );
  // An indicator pane: its indicator's value label.
  const oscillator = { y: 46, top: 36, bottom: 56 };
  const inOscillatorPane = {
    chart,
    overlay: inPane("oscillator_pane"),
    yAxis: paneAxis,
    bounding,
  };
  assert.deepEqual(overlayAxisFixedLabels(inOscillatorPane), [oscillator]);
  // Without an axis, or with No overlapping labels off: none.
  assert.deepEqual(
    overlayAxisFixedLabels({ ...inOscillatorPane, yAxis: null }),
    []
  );
  setNoOverlappingLabels(chart, false);
  assert.deepEqual(overlayAxisFixedLabels(inOscillatorPane), []);
  setNoOverlappingLabels(chart, true);
  assert.deepEqual(overlayAxisFixedLabels(inOscillatorPane), [oscillator]);
});

test("a price is written as the price axis writes it", () => {
  const chart = {
    getSymbol: () => ({
      ticker: "BTCUSDT",
      pricePrecision: 1,
      volumePrecision: 3,
    }),
    getThousandsSeparator: () => ({
      sign: ",",
      format: (value: string | number) =>
        String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ","),
    }),
    getDecimalFold: () => ({
      threshold: 3,
      format: (value: string | number) => String(value),
    }),
  };
  assert.equal(formatAxisPrice(chart, 64250.56), "64,250.6");
  const noSymbol = { ...chart, getSymbol: () => null };
  assert.equal(formatAxisPrice(noSymbol, 1.5), "1.50");
});
