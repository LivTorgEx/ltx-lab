// The volume profile indicators, listed in the Indicators dialog like every other indicator
// (TradingView "Volume profiles" help folder 43000587408 and the Time price opportunity
// indicator 43000713306): Auto anchored, Periodic, Session, Session HD and Visible range volume
// profile and Time price opportunity. Each reads the lower-timeframe bars of the chart symbol
// that `chartTypes/IntrabarDataLoader.tsx` passes as `extendData` (`IntrabarIndicatorData`);
// without them it draws nothing. Fixed range volume profile is the drawing tool of that name,
// in the drawing toolbar only.
import {
  registerIndicator,
  type Bounding,
  type Chart,
  type IndicatorDrawParams,
  type KLineData,
  type XAxis,
  type YAxis,
} from "klinecharts";
import { calendarPeriodStart, groupIntrabars } from "@ltx-lab/ta";

import {
  chartIntrabarFrame,
  intrabarWindow,
  rangeProfileTimeframe,
  sessionProfileTimeframe,
  volumeDeltaIntrabarTimeframe,
  type IntrabarFrame,
  type IntrabarRequest,
  type IntrabarView,
} from "../chartTypes/lowerTimeframes";
import { paintSeriesPrimitives } from "./mainSeries";
import type { SeriesPrimitive } from "../chartTypes/seriesGeometry";
import {
  PROFILE_MAX_ROWS,
  SESSION_PROFILE_MAX_TIMEFRAME,
  priceProfile,
  profileExtensions,
  profileGeometry,
  profilePeriodStart,
  profileRowsLayout,
  profileSpans,
  sessionHistogramStyle,
  sessionIntrabarRequest,
  sessionStart,
  spanProfileGeometry,
  spanProfiles,
  type PriceProfile,
  type PriceProfileOptions,
  type ProfileBar,
  type ProfileExtend,
  type ProfileHistogramStyle,
  type ProfilePeriodUnit,
  type ProfileSpan,
  type ProfileVolumeMode,
  type SpanProfileCache,
} from "../chartTypes/sessionProfile";
import {
  tpoGeometry,
  tpoIntrabarRequest,
  tpoPeriodStart,
  tpoProfiles,
  tpoRowHeight,
  type TpoProfile,
} from "../chartTypes/tpo";
import { resolveChartColor, themeColor } from "../display/chartColor";
import { readChartTheme } from "../display/chartTheme";
import { DEFAULT_CHART_TYPE_STYLES } from "../display/chartTypeSettings";
import type {
  ChartSessionProfileTypeStyle,
  ChartTpoTypeStyle,
} from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import {
  calcCalendarPeriod,
  calcFlag,
  calcParam,
  chartTimeframe,
} from "./indicatorSeries";
import { volumeDeltaTimeframe } from "./volumeDeltaCandles";

const DAY_MS = 86_400_000;

export const AUTO_ANCHORED_VOLUME_PROFILE = "Auto anchored volume profile";
export const PERIODIC_VOLUME_PROFILE = "Periodic volume profile";
export const SESSION_VOLUME_PROFILE = "Session volume profile";
export const SESSION_VOLUME_PROFILE_HD = "Session volume profile HD";
export const TIME_PRICE_OPPORTUNITY = "Time price opportunity";
export const VISIBLE_RANGE_VOLUME_PROFILE = "Visible range volume profile";
/** The indicators of `indicators/volumeDelta.ts` and `cumulativeVolumeDelta.ts`. */
export const VOLUME_DELTA = "Volume delta";
export const CUMULATIVE_VOLUME_DELTA = "Cumulative volume delta";

/** Every indicator that reads lower-timeframe bars (the loader feeds them). */
export const INTRABAR_INDICATOR_NAMES: ReadonlySet<string> = new Set([
  AUTO_ANCHORED_VOLUME_PROFILE,
  PERIODIC_VOLUME_PROFILE,
  SESSION_VOLUME_PROFILE,
  SESSION_VOLUME_PROFILE_HD,
  TIME_PRICE_OPPORTUNITY,
  VISIBLE_RANGE_VOLUME_PROFILE,
  VOLUME_DELTA,
  CUMULATIVE_VOLUME_DELTA,
]);

/**
 * The lower-timeframe bars an intrabar indicator reads, set by `IntrabarDataLoader` on its
 * `extendData` (oldest first; it also satisfies `VolumeDeltaData`).
 */
export type IntrabarIndicatorData = {
  bars: readonly KLineData[];
  /** Timeframe of `bars`, seconds. */
  timeframe: number;
  /** The symbol's price tick (Ticks per row); `null` when unknown. */
  tickSize: number | null;
};

type IndicatorData = IntrabarIndicatorData | undefined;

/** Font size of the values in px (klinecharts' default text size, as the main series). */
const VALUE_TEXT_SIZE = 12;
const TEXT_COLOR: ChartColor = themeColor("foreground");

const VOLUME_MODES: readonly ProfileVolumeMode[] = [
  "up_down",
  "total",
  "delta",
];

function calcVolumeMode(
  params: readonly number[],
  index: number
): ProfileVolumeMode {
  return VOLUME_MODES[Math.floor(calcParam(params, index, 0))] ?? "up_down";
}

/** "Rows Layout" (0 Number of rows, 1 Ticks per row) and "Row Size" at `index + 1`. */
function calcRowsLayout(
  params: readonly number[],
  index: number
): ChartSessionProfileTypeStyle["rowsLayout"] {
  const size = Math.max(1, calcParam(params, index + 1, 24));
  return calcFlag(params, index, false)
    ? { kind: "ticks", ticksPerRow: size }
    : { kind: "rows", rows: size };
}

function profileOptions(
  params: readonly number[],
  layoutIndex: number,
  valueAreaIndex: number,
  tickSize: number | null
): PriceProfileOptions {
  return {
    layout: profileRowsLayout(calcRowsLayout(params, layoutIndex)),
    tickSize,
    valueAreaPercent: calcParam(params, valueAreaIndex, 70),
  };
}

/** The histogram of the indicators: the Session volume profile defaults with `overrides`. */
function histogramStyle(
  overrides: Partial<ProfileHistogramStyle>
): ProfileHistogramStyle {
  return {
    ...sessionHistogramStyle(DEFAULT_CHART_TYPE_STYLES.session_volume_profile),
    ...overrides,
  };
}

function calcExtend(params: readonly number[], first: number): ProfileExtend {
  return {
    poc: calcFlag(params, first, false),
    vah: calcFlag(params, first + 1, false),
    val: calcFlag(params, first + 2, false),
  };
}

/** The chart timeframe in ms, from the bar spacing. */
function intervalOf(dataList: readonly KLineData[]): number {
  return chartTimeframe(dataList);
}

/** The draw's frame, theme colours and font, and a painter for shapes. */
function drawContext(params: {
  ctx: CanvasRenderingContext2D;
  chart: Chart;
  bounding: Bounding;
  xAxis: XAxis;
  yAxis: YAxis;
}): {
  frame: IntrabarFrame;
  paint: (shapes: readonly SeriesPrimitive[]) => void;
} {
  const frame = chartIntrabarFrame(
    params.chart,
    params.bounding,
    params.xAxis,
    params.yAxis
  );
  const theme = readChartTheme(params.chart.getDom());
  const font = `${VALUE_TEXT_SIZE}px ${theme.fontFamily}`;
  return {
    frame,
    paint: (shapes) =>
      paintSeriesPrimitives(
        params.ctx,
        shapes,
        (color) => resolveChartColor(color, theme),
        font
      ),
  };
}

/** The distinct profiles of the visible rows (one bar beyond each edge), oldest first. */
function visibleProfiles<P>(
  rows: readonly { profile: P | null }[],
  chart: Chart
): P[] {
  const { from, to } = chart.getVisibleRange();
  const seen = new Set<P>();
  for (
    let index = Math.max(0, from - 1);
    index < Math.min(rows.length, to + 1);
    index += 1
  ) {
    const profile = rows[index]?.profile;
    if (profile !== undefined && profile !== null) {
      seen.add(profile);
    }
  }
  return [...seen];
}

/** Span profile caches by indicator id (`spanProfiles` builds only the changed spans again). */
const SPAN_CACHES = new Map<string, SpanProfileCache>();

function spanCache(id: string): SpanProfileCache {
  const cache = SPAN_CACHES.get(id) ?? new Map();
  SPAN_CACHES.set(id, cache);
  return cache;
}

type SpanProfileRow = { profile: PriceProfile | null };

/**
 * Each chart bar's row: the profile of the span it belongs to (`byStart`: by span start).
 * The spans hold every chart bar in order (`profileSpans`).
 */
function spanRows<P>(
  dataList: readonly KLineData[],
  spans: readonly ProfileSpan[],
  byStart: ReadonlyMap<number, P>
): { profile: P | null }[] {
  const rows: { profile: P | null }[] = [];
  for (const span of spans) {
    const profile = byStart.get(span.start) ?? null;
    for (let count = 0; count < span.barTimes.length; count += 1) {
      rows.push({ profile });
    }
  }
  while (rows.length < dataList.length) {
    rows.push({ profile: null });
  }
  return rows;
}

function profilesByStart(
  profiles: readonly PriceProfile[]
): Map<number, PriceProfile> {
  return new Map(profiles.map((profile) => [profile.start, profile]));
}

function emptyRows<R>(dataList: readonly KLineData[], row: R): R[] {
  return dataList.map(() => row);
}

// ---------------------------------------------------------------------------------------
// Visible range volume profile (TradingView help 43000703076)
// Inputs: Rows layout (0 Number of rows, 1 Ticks per row), Row size, Volume (0 Up/Down,
// 1 Total, 2 Delta), Value area volume %, Width (% of the box), Placement (0 Left, 1 Right).
// One profile of the visible bars; the box is the pane.

export const VISIBLE_RANGE_DEFAULTS: readonly number[] = [0, 24, 0, 70, 30, 1];

/**
 * A chart bar's lower-timeframe bars and the symbol's price tick they were fed with. The
 * profile is built in the draw, which sees the indicator's own `extendData`, not the fed one
 * (`feedIndicator` passes it to the calc only), so the tick travels in the rows.
 */
type RangeProfileRow = {
  bars: readonly ProfileBar[];
  tickSize: number | null;
};

const VISIBLE_PROFILES = new WeakMap<
  readonly RangeProfileRow[],
  { key: string; profile: PriceProfile | null }
>();

/** Each chart bar's lower-timeframe bars (those opening in its time slot). */
export function rangeProfileRows(
  dataList: readonly KLineData[],
  data: IndicatorData
): RangeProfileRow[] {
  if (data === undefined) {
    return emptyRows(dataList, { bars: [], tickSize: null });
  }
  const { tickSize } = data;
  return groupIntrabars(
    dataList.map((bar) => bar.timestamp),
    data.bars,
    intervalOf(dataList)
  ).map((bars) => ({ bars, tickSize }));
}

/** The profile of the rows `from` to `to` (exclusive), with the price tick of the rows. */
export function visibleRangeProfile(
  rows: readonly RangeProfileRow[],
  dataList: readonly KLineData[],
  from: number,
  to: number,
  params: readonly number[]
): PriceProfile | null {
  const visible = rows.slice(Math.max(0, from), Math.max(0, to));
  const bars = visible.flatMap((row) => row.bars);
  const first = dataList[Math.max(0, from)];
  const last = dataList[Math.min(dataList.length, to) - 1];
  if (first === undefined || last === undefined) {
    return null;
  }
  return priceProfile(
    bars,
    first.timestamp,
    last.timestamp + intervalOf(dataList),
    profileOptions(params, 0, 3, visible[0]?.tickSize ?? null)
  );
}

registerIndicator<RangeProfileRow, number, IndicatorData>({
  name: VISIBLE_RANGE_VOLUME_PROFILE,
  shortName: "VRVP",
  series: "price",
  calcParams: [...VISIBLE_RANGE_DEFAULTS],
  extendData: undefined,
  figures: [],
  calc: (dataList, indicator) =>
    rangeProfileRows(dataList, indicator.extendData),
  draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
    const params = indicator.calcParams;
    const { from, to } = chart.getVisibleRange();
    // The tick is part of `indicator.result`, the cache's key.
    const key = `${from}|${to}|${params.join(",")}`;
    const cached = VISIBLE_PROFILES.get(indicator.result);
    const profile =
      cached !== undefined && cached.key === key
        ? cached.profile
        : visibleRangeProfile(
            indicator.result,
            chart.getDataList(),
            from,
            to,
            params
          );
    VISIBLE_PROFILES.set(indicator.result, { key, profile });
    if (profile === null) {
      return true;
    }
    const { frame, paint } = drawContext({
      ctx,
      chart,
      bounding,
      xAxis,
      yAxis,
    });
    paint(
      profileGeometry(
        profile,
        0,
        frame.width,
        frame,
        histogramStyle({
          volume: calcVolumeMode(params, 2),
          widthPercent: calcParam(params, 4, 30),
          placement: calcFlag(params, 5, true) ? "right" : "left",
        }),
        TEXT_COLOR
      )
    );
    return true;
  },
});

// ---------------------------------------------------------------------------------------
// Session volume profile (TradingView help 43000703072)
// Inputs: Rows layout, Row size, Volume, Value area volume %, Extend POC right, Extend VAH
// right, Extend VAL right, Developing POC, Developing VA. One profile per session (the UTC
// day) in the box of its bars; intraday and 1D charts only.

export const SESSION_DEFAULTS: readonly number[] = [
  0, 24, 0, 70, 0, 0, 0, 0, 0,
];

/** The session profiles of the chart bars from the indicator's lower-timeframe bars. */
export function sessionIndicatorProfiles(
  dataList: readonly KLineData[],
  data: IndicatorData,
  params: readonly number[],
  cache?: SpanProfileCache
): { spans: ProfileSpan[]; profiles: PriceProfile[] } {
  const interval = intervalOf(dataList);
  if (data === undefined || interval > SESSION_PROFILE_MAX_TIMEFRAME * 1_000) {
    return { spans: [], profiles: [] };
  }
  const spans = profileSpans(
    dataList.map((bar) => bar.timestamp),
    interval,
    sessionStart
  );
  return {
    spans,
    profiles: spanProfiles(
      spans,
      data.bars,
      profileOptions(params, 0, 3, data.tickSize),
      calcFlag(params, 7, false) || calcFlag(params, 8, false),
      interval,
      cache
    ),
  };
}

function drawSpanProfiles(
  params: IndicatorDrawParams<SpanProfileRow, number, IndicatorData>,
  histogram: ProfileHistogramStyle,
  extend: ProfileExtend
): boolean {
  const { ctx, chart, indicator, bounding, xAxis, yAxis } = params;
  const profiles = visibleProfiles(indicator.result, chart);
  if (profiles.length === 0) {
    return true;
  }
  const { frame, paint } = drawContext({ ctx, chart, bounding, xAxis, yAxis });
  paint(
    spanProfileGeometry(
      frame,
      profiles,
      chart.getDataList(),
      histogram,
      extend,
      TEXT_COLOR
    )
  );
  return true;
}

registerIndicator<SpanProfileRow, number, IndicatorData>({
  name: SESSION_VOLUME_PROFILE,
  shortName: "SVP",
  series: "price",
  calcParams: [...SESSION_DEFAULTS],
  extendData: undefined,
  figures: [],
  calc: (dataList, indicator) => {
    const { spans, profiles } = sessionIndicatorProfiles(
      dataList,
      indicator.extendData,
      indicator.calcParams,
      spanCache(indicator.id)
    );
    return spanRows(dataList, spans, profilesByStart(profiles));
  },
  draw: (params) => {
    const values = params.indicator.calcParams;
    return drawSpanProfiles(
      params,
      histogramStyle({
        volume: calcVolumeMode(values, 2),
        developingPoc: calcFlag(values, 7, false),
        developingVa: calcFlag(values, 8, false),
      }),
      calcExtend(values, 4)
    );
  },
});

// ---------------------------------------------------------------------------------------
// Session volume profile HD (TradingView help 43000557450)
// Inputs: Volume, Value area volume %, Extend POC right, Extend VAH right, Extend VAL right.
// No rows layout: each session gets as many rows as its height on screen holds (one per
// `HD_ROW_PIXELS`, at least `HD_MIN_ROWS`), so "when fewer bars appear on the chart, more
// levels are displayed" (TradingView docs).

export const SESSION_HD_DEFAULTS: readonly number[] = [0, 70, 0, 0, 0];

/** Pixels per row and the fewest rows of a session's HD profile (unverified). */
export const HD_ROW_PIXELS = 4;
export const HD_MIN_ROWS = 24;

/** A session of the HD profile: its span, the lower-timeframe bars and their price range. */
export type HdSession = {
  span: ProfileSpan;
  bars: readonly ProfileBar[];
  low: number;
  high: number;
};

export type HdRow = { profile: HdSession | null };

/** The sessions of the chart bars with the lower-timeframe bars opening in each. */
export function hdSessions(
  dataList: readonly KLineData[],
  data: IndicatorData
): HdSession[] {
  const interval = intervalOf(dataList);
  if (data === undefined || interval > SESSION_PROFILE_MAX_TIMEFRAME * 1_000) {
    return [];
  }
  const spans = profileSpans(
    dataList.map((bar) => bar.timestamp),
    interval,
    sessionStart
  );
  const sessions: HdSession[] = [];
  let cursor = 0;
  for (const span of spans) {
    const bars: ProfileBar[] = [];
    while (
      cursor < data.bars.length &&
      (data.bars[cursor]?.timestamp ?? 0) < span.end
    ) {
      const bar = data.bars[cursor];
      if (bar !== undefined && bar.timestamp >= span.start) {
        bars.push(bar);
      }
      cursor += 1;
    }
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const bar of bars) {
      low = Math.min(low, bar.low);
      high = Math.max(high, bar.high);
    }
    if (bars.length > 0) {
      sessions.push({ span, bars, low, high });
    }
  }
  return sessions;
}

/** Each chart bar's row: its session (`null` for a session without lower-timeframe bars). */
export function hdRows(
  dataList: readonly KLineData[],
  data: IndicatorData
): HdRow[] {
  const sessions = hdSessions(dataList, data);
  return spanRows(
    dataList,
    profileSpans(
      dataList.map((bar) => bar.timestamp),
      intervalOf(dataList),
      sessionStart
    ),
    new Map(sessions.map((session) => [session.span.start, session]))
  );
}

/** Rows of an HD session `height` px tall. */
export function hdRowCount(height: number): number {
  return Math.min(
    PROFILE_MAX_ROWS,
    Math.max(HD_MIN_ROWS, Math.round(height / HD_ROW_PIXELS))
  );
}

/** The detailed profile of an HD session drawn `height` px tall. */
export function hdProfile(
  session: HdSession,
  height: number,
  params: readonly number[],
  tickSize: number | null,
  cache?: SpanProfileCache
): PriceProfile | null {
  return (
    spanProfiles(
      [session.span],
      session.bars,
      {
        layout: { kind: "numberOfRows", rows: hdRowCount(height) },
        tickSize,
        valueAreaPercent: calcParam(params, 1, 70),
      },
      false,
      0,
      cache
    )[0] ?? null
  );
}

registerIndicator<HdRow, number, IndicatorData>({
  name: SESSION_VOLUME_PROFILE_HD,
  shortName: "SVP HD",
  series: "price",
  calcParams: [...SESSION_HD_DEFAULTS],
  extendData: undefined,
  figures: [],
  calc: (dataList, indicator) => hdRows(dataList, indicator.extendData),
  draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
    const sessions = visibleProfiles(indicator.result, chart);
    if (sessions.length === 0) {
      return true;
    }
    const params = indicator.calcParams;
    const tickSize = indicator.extendData?.tickSize ?? null;
    const cache = spanCache(indicator.id);
    const { frame, paint } = drawContext({
      ctx,
      chart,
      bounding,
      xAxis,
      yAxis,
    });
    const dataList = chart.getDataList();
    const histogram = histogramStyle({ volume: calcVolumeMode(params, 0) });
    const extend = calcExtend(params, 2);
    const shapes = sessions.flatMap((session) => {
      const profile = hdProfile(
        session,
        frame.toY(session.low) - frame.toY(session.high),
        params,
        tickSize,
        cache
      );
      if (profile === null) {
        return [];
      }
      const left = frame.timeToX(profile.start) - frame.halfGapBar;
      const right = frame.timeToX(profile.end) - frame.halfGapBar;
      return profileGeometry(
        profile,
        left,
        right,
        frame,
        histogram,
        TEXT_COLOR,
        profileExtensions(profile, dataList, frame, extend)
      );
    });
    paint(shapes);
    return true;
  },
});

// ---------------------------------------------------------------------------------------
// Periodic volume profile (TradingView help 43000703071)
// Inputs: Period (count), Period unit (0 Bar, 1 Minute, 2 Hour, 3 Day, 4 Week, 5 Month),
// Rows layout, Row size, Volume, Value area volume %, Extend POC right, Extend VAH right,
// Extend VAL right, Developing POC, Developing VA. Profiles are aligned by the start of the
// year (TradingView docs); a Bar period counts chart bars from the first loaded bar.

export const PERIODIC_DEFAULTS: readonly number[] = [
  1, 3, 0, 24, 0, 70, 0, 0, 0, 0, 0,
];

type PeriodUnit = "bar" | ProfilePeriodUnit;

const PERIOD_UNITS: readonly PeriodUnit[] = [
  "bar",
  "minute",
  "hour",
  "day",
  "week",
  "month",
];

function calcPeriodUnit(params: readonly number[], index: number): PeriodUnit {
  return PERIOD_UNITS[Math.floor(calcParam(params, index, 3))] ?? "day";
}

/** The period start of each chart bar of a Periodic volume profile. */
export function periodicKey(
  dataList: readonly KLineData[],
  params: readonly number[]
): (time: number, index: number) => number {
  const count = Math.max(1, Math.round(calcParam(params, 0, 1)));
  const unit = calcPeriodUnit(params, 1);
  if (unit === "bar") {
    return (time, index) =>
      dataList[Math.floor(index / count) * count]?.timestamp ?? time;
  }
  return (time) => profilePeriodStart(time, unit, count);
}

export function periodicIndicatorProfiles(
  dataList: readonly KLineData[],
  data: IndicatorData,
  params: readonly number[],
  cache?: SpanProfileCache
): { spans: ProfileSpan[]; profiles: PriceProfile[] } {
  if (data === undefined) {
    return { spans: [], profiles: [] };
  }
  const interval = intervalOf(dataList);
  const spans = profileSpans(
    dataList.map((bar) => bar.timestamp),
    interval,
    periodicKey(dataList, params)
  );
  return {
    spans,
    profiles: spanProfiles(
      spans,
      data.bars,
      profileOptions(params, 2, 5, data.tickSize),
      calcFlag(params, 9, false) || calcFlag(params, 10, false),
      interval,
      cache
    ),
  };
}

registerIndicator<SpanProfileRow, number, IndicatorData>({
  name: PERIODIC_VOLUME_PROFILE,
  shortName: "PVP",
  series: "price",
  calcParams: [...PERIODIC_DEFAULTS],
  extendData: undefined,
  figures: [],
  calc: (dataList, indicator) => {
    const { spans, profiles } = periodicIndicatorProfiles(
      dataList,
      indicator.extendData,
      indicator.calcParams,
      spanCache(indicator.id)
    );
    return spanRows(dataList, spans, profilesByStart(profiles));
  },
  draw: (params) => {
    const values = params.indicator.calcParams;
    return drawSpanProfiles(
      params,
      histogramStyle({
        volume: calcVolumeMode(values, 4),
        developingPoc: calcFlag(values, 9, false),
        developingVa: calcFlag(values, 10, false),
      }),
      calcExtend(values, 6)
    );
  },
});

// ---------------------------------------------------------------------------------------
// Auto anchored volume profile (TradingView help 43000703077)
// Inputs: Anchor period (0 Auto, 1 Highest high, 2 Lowest low, 3 Highest volume, 4 Session,
// 5 Week, 6 Month, 7 Quarter, 8 Year, 9 Decade, 10 Century), Length (bars of the highest /
// lowest anchors), Rows layout, Row size, Volume, Value area volume %, Width (% of the box),
// Placement (0 Left, 1 Right), Developing POC, Developing VA. One profile from the anchor to
// the last bar.

export const AUTO_ANCHORED_DEFAULTS: readonly number[] = [
  0, 20, 0, 24, 0, 70, 30, 1, 0, 0,
];

export const AUTO_ANCHORS = [
  "auto",
  "highest_high",
  "lowest_low",
  "highest_volume",
  "session",
  "week",
  "month",
  "quarter",
  "year",
  "decade",
  "century",
] as const;

export type AutoAnchor = (typeof AUTO_ANCHORS)[number];

/**
 * "Auto" by chart timeframe (TradingView docs): intraday → Session, 1D → Month, 2D–10D →
 * Quarter, 11D–60D → Year, longer → Decade.
 */
export function autoAnchorOf(
  timeframeMs: number
): Exclude<
  AutoAnchor,
  "auto" | "highest_high" | "lowest_low" | "highest_volume"
> {
  if (timeframeMs < DAY_MS) {
    return "session";
  }
  if (timeframeMs <= DAY_MS) {
    return "month";
  }
  if (timeframeMs <= 10 * DAY_MS) {
    return "quarter";
  }
  return timeframeMs <= 60 * DAY_MS ? "year" : "decade";
}

/** The bar of the last `length` bars with the largest `value` (the latest on a tie; unverified). */
function extremeBar(
  dataList: readonly KLineData[],
  length: number,
  value: (bar: KLineData) => number
): KLineData | undefined {
  let best: KLineData | undefined;
  for (const bar of dataList.slice(-Math.max(1, Math.round(length)))) {
    if (best === undefined || value(bar) >= value(best)) {
      best = bar;
    }
  }
  return best;
}

/** Start (ms) of the Auto anchored profile of the chart bars; `null` without bars. */
export function autoAnchorStart(
  dataList: readonly KLineData[],
  params: readonly number[]
): number | null {
  const last = dataList[dataList.length - 1];
  if (last === undefined) {
    return null;
  }
  const chosen = AUTO_ANCHORS[Math.floor(calcParam(params, 0, 0))] ?? "auto";
  const anchor =
    chosen === "auto" ? autoAnchorOf(intervalOf(dataList)) : chosen;
  const length = calcParam(params, 1, 20);
  const year = new Date(last.timestamp).getUTCFullYear();
  switch (anchor) {
    case "highest_high":
      return extremeBar(dataList, length, (bar) => bar.high)?.timestamp ?? null;
    case "lowest_low":
      return extremeBar(dataList, length, (bar) => -bar.low)?.timestamp ?? null;
    case "highest_volume":
      return (
        extremeBar(dataList, length, (bar) => bar.volume ?? 0)?.timestamp ??
        null
      );
    case "session":
      return sessionStart(last.timestamp);
    case "week":
    case "month":
    case "quarter":
    case "year":
      return calendarPeriodStart(last.timestamp, anchor);
    case "decade":
      return Date.UTC(Math.floor(year / 10) * 10, 0, 1);
    case "century":
      return Date.UTC(Math.floor(year / 100) * 100, 0, 1);
  }
}

/** The Auto anchored profile of the chart bars from the indicator's lower-timeframe bars. */
export function autoAnchoredProfile(
  dataList: readonly KLineData[],
  data: IndicatorData,
  params: readonly number[],
  cache?: SpanProfileCache
): PriceProfile | null {
  const start = autoAnchorStart(dataList, params);
  const last = dataList[dataList.length - 1];
  if (data === undefined || start === null || last === undefined) {
    return null;
  }
  const interval = intervalOf(dataList);
  if (!Number.isFinite(interval)) {
    return null;
  }
  const span: ProfileSpan = {
    start,
    end: last.timestamp + interval,
    barTimes: dataList
      .filter((bar) => bar.timestamp >= start)
      .map((bar) => bar.timestamp),
  };
  return (
    spanProfiles(
      [span],
      data.bars.filter((bar) => bar.timestamp >= start),
      profileOptions(params, 2, 5, data.tickSize),
      calcFlag(params, 8, false) || calcFlag(params, 9, false),
      interval,
      cache
    )[0] ?? null
  );
}

registerIndicator<SpanProfileRow, number, IndicatorData>({
  name: AUTO_ANCHORED_VOLUME_PROFILE,
  shortName: "AAVP",
  series: "price",
  calcParams: [...AUTO_ANCHORED_DEFAULTS],
  extendData: undefined,
  figures: [],
  calc: (dataList, indicator) => {
    const profile = autoAnchoredProfile(
      dataList,
      indicator.extendData,
      indicator.calcParams,
      spanCache(indicator.id)
    );
    return emptyRows(dataList, { profile });
  },
  draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
    const profile =
      indicator.result[indicator.result.length - 1]?.profile ?? null;
    if (profile === null) {
      return true;
    }
    const params = indicator.calcParams;
    const { frame, paint } = drawContext({
      ctx,
      chart,
      bounding,
      xAxis,
      yAxis,
    });
    const left = frame.timeToX(profile.start) - frame.halfGapBar;
    const right = frame.timeToX(profile.end) - frame.halfGapBar;
    paint(
      profileGeometry(
        profile,
        left,
        right,
        frame,
        histogramStyle({
          volume: calcVolumeMode(params, 4),
          widthPercent: calcParam(params, 6, 30),
          placement: calcFlag(params, 7, true) ? "right" : "left",
          developingPoc: calcFlag(params, 8, false),
          developingVa: calcFlag(params, 9, false),
        }),
        TEXT_COLOR
      )
    );
    return true;
  },
});

// ---------------------------------------------------------------------------------------
// Time price opportunity (TradingView help 43000713306)
// Inputs: Period (0 Day, 1 Week, 2 Month), Periods, Block size (seconds), Ticks per row
// (0 Auto), Value area %, Initial balance blocks, Volume profile (0 off, 1 on), Expand blocks
// (0 off, 1 on). The profile of each period at its left, the volume profile at its right.

export const TPO_DEFAULTS: readonly number[] = [0, 1, 1_800, 0, 70, 2, 1, 0];

const TPO_PERIODS: readonly ChartTpoTypeStyle["period"][] = [
  "day",
  "week",
  "month",
];

/** The TPO style of the indicator's inputs over the chart type's defaults. */
export function tpoIndicatorStyle(
  params: readonly number[]
): ChartTpoTypeStyle {
  const base = DEFAULT_CHART_TYPE_STYLES.tpo;
  const ticks = Math.round(calcParam(params, 3, 0));
  return {
    ...base,
    period: TPO_PERIODS[Math.floor(calcParam(params, 0, 0))] ?? "day",
    periods: Math.max(1, Math.round(calcParam(params, 1, 1))),
    blockSize: Math.max(1, calcParam(params, 2, 1_800)),
    rowSize:
      ticks > 0 ? { kind: "ticks", ticksPerRow: ticks } : { kind: "auto" },
    valueAreaPercent: calcParam(params, 4, 70),
    initialBalance: {
      visible: base.initialBalance.visible,
      blocks: Math.max(1, Math.round(calcParam(params, 5, 2))),
    },
    volumeProfile: {
      visible: calcFlag(params, 6, true),
      values: base.volumeProfile.values,
    },
  };
}

type TpoRow = { profile: TpoProfile | null };

/** The TPO profiles of the chart bars' periods, one row per chart bar. */
export function tpoIndicatorRows(
  dataList: readonly KLineData[],
  data: IndicatorData,
  params: readonly number[]
): TpoRow[] {
  if (data === undefined) {
    return emptyRows(dataList, { profile: null });
  }
  const style = tpoIndicatorStyle(params);
  const rowHeight = tpoRowHeight(style.rowSize, dataList, data.tickSize);
  if (rowHeight === null) {
    return emptyRows(dataList, { profile: null });
  }
  const byStart = new Map(
    tpoProfiles(data.bars, style, rowHeight).map((profile) => [
      profile.start,
      profile,
    ])
  );
  return dataList.map((bar) => ({
    profile:
      byStart.get(tpoPeriodStart(bar.timestamp, style.period, style.periods)) ??
      null,
  }));
}

registerIndicator<TpoRow, number, IndicatorData>({
  name: TIME_PRICE_OPPORTUNITY,
  shortName: "TPO",
  series: "price",
  calcParams: [...TPO_DEFAULTS],
  extendData: undefined,
  figures: [],
  calc: (dataList, indicator) =>
    tpoIndicatorRows(dataList, indicator.extendData, indicator.calcParams),
  draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
    const profiles = visibleProfiles(indicator.result, chart);
    if (profiles.length === 0) {
      return true;
    }
    const params = indicator.calcParams;
    const { frame, paint } = drawContext({
      ctx,
      chart,
      bounding,
      xAxis,
      yAxis,
    });
    paint(
      tpoGeometry(
        frame,
        profiles,
        tpoIndicatorStyle(params),
        TEXT_COLOR,
        calcFlag(params, 7, false) ? "expanded" : "stacked"
      )
    );
    return true;
  },
});

// ---------------------------------------------------------------------------------------
// What the loader requests for each intrabar indicator.

/** The bars the indicator `name` with `params` needs for `view`; `null`: none. */
export function intrabarIndicatorRequest(
  name: string,
  params: readonly number[],
  view: IntrabarView,
  supported: readonly number[]
): IntrabarRequest | null {
  const window = intrabarWindow(view);
  if (window === null) {
    return null;
  }
  const chartMs = view.timeframe * 1_000;
  switch (name) {
    case VISIBLE_RANGE_VOLUME_PROFILE: {
      const first = view.bars[Math.max(0, view.from)];
      const last = view.bars[Math.min(view.bars.length, view.to) - 1];
      if (first === undefined || last === undefined) {
        return null;
      }
      return {
        timeframes: [
          rangeProfileTimeframe({
            from: first.timestamp,
            to: Math.min(view.end, last.timestamp + chartMs),
            chartTimeframe: view.timeframe,
            supported,
          }),
        ],
        ...window,
      };
    }
    case SESSION_VOLUME_PROFILE:
    case SESSION_VOLUME_PROFILE_HD:
      return sessionIntrabarRequest(view, supported);
    case PERIODIC_VOLUME_PROFILE: {
      const key = periodicKey(view.bars, params);
      const firstIndex = Math.max(
        0,
        view.from - Math.max(1, view.to - view.from)
      );
      const first = view.bars[firstIndex];
      return {
        timeframes: [sessionProfileTimeframe(view.timeframe, supported)],
        from:
          first === undefined ? window.from : key(first.timestamp, firstIndex),
        to: window.to,
      };
    }
    case AUTO_ANCHORED_VOLUME_PROFILE: {
      const start = autoAnchorStart(view.bars, params);
      if (start === null) {
        return null;
      }
      return {
        timeframes: [
          rangeProfileTimeframe({
            from: start,
            to: view.end,
            chartTimeframe: view.timeframe,
            supported,
          }),
        ],
        from: start,
        to: view.end,
      };
    }
    case TIME_PRICE_OPPORTUNITY:
      return tpoIntrabarRequest(view, tpoIndicatorStyle(params), supported);
    case VOLUME_DELTA:
    case CUMULATIVE_VOLUME_DELTA: {
      const cumulative = name === CUMULATIVE_VOLUME_DELTA;
      const timeframe = volumeDeltaIntrabarTimeframe(
        Math.round(
          volumeDeltaTimeframe(view.bars, params, cumulative ? 1 : 0) / 1_000
        ),
        view.timeframe,
        supported
      );
      if (timeframe === null) {
        return null;
      }
      return {
        timeframes: [timeframe],
        from: cumulative
          ? calendarPeriodStart(
              window.from,
              calcCalendarPeriod(params, 0, "day")
            )
          : window.from,
        to: window.to,
      };
    }
    default:
      return null;
  }
}
