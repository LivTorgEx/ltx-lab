import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Chart, Indicator, KLineData } from "klinecharts";
import { groupIntrabars } from "@ltx-lab/ta";

import { useChart } from "../context/chart";
import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import {
  cachedBarsFetch,
  loadLowerTimeframeBars,
  mergeLiveBars,
  type LowerTimeframeLoad,
} from "../data/lowerTimeframeBars";
import { themeColor } from "../display/chartColor";
import { forecastStart, realBarCount } from "../forecast/forecastData";
import {
  applyRealtimeTradeUpdate,
  type RealtimeKLineData,
} from "../helpers/realtimeCandle";
import {
  paintSeriesPrimitives,
  redrawMainSeries,
  registerMainSeriesPainter,
  type MainSeriesPaintContext,
} from "../indicators/mainSeries";
import {
  INTRABAR_INDICATOR_NAMES,
  intrabarIndicatorRequest,
  type IntrabarIndicatorData,
} from "../indicators/volumeProfiles";
import type {
  ChartFootprintTypeStyle,
  ChartSessionProfileTypeStyle,
  ChartSettingsIndicator,
  ChartTpoTypeStyle,
  ChartType,
  ChartTypeStyles,
} from "../types/client/chart";
import type { WebsocketTradeEvent } from "../types/client/websocket";
import {
  addFootprintTrade,
  footprintBar,
  footprintGeometry,
  footprintIntrabarRequest,
  footprintLevels,
  footprintRowHeight,
  footprintTradeVolumes,
  intrabarVolume,
  type FootprintBar,
  type FootprintLevel,
  type FootprintTradeLadder,
} from "./footprint";
import {
  chartIntrabarFrame,
  type IntrabarRequest,
  type IntrabarView,
} from "./lowerTimeframes";
import {
  sessionIntrabarRequest,
  sessionProfileGeometry,
  sessionProfiles,
  type PriceProfile,
  type SpanProfileCache,
} from "./sessionProfile";
import {
  tpoGeometry,
  tpoIntrabarRequest,
  tpoPriceLineGeometry,
  tpoProfiles,
  tpoRowHeight,
  type TpoProfile,
} from "./tpo";

// ---------------------------------------------------------------------------------------
// The painters of the volume-based chart types (Volume footprint, Time price opportunity,
// Session volume profile), drawing from the lower-timeframe bars the loader keeps per chart.

/** The lower-timeframe bars of a chart's volume-based chart type. */
type ChartIntrabars = {
  /** The chart type they were loaded for. */
  chartType: ChartType;
  /** Chart timeframe, seconds. */
  timeframe: number;
  /** Lower-timeframe bars, oldest first: the loaded ones and those built from live trades. */
  bars: readonly KLineData[];
  tickSize: number | null;
  /** Live trades by chart bar time, for the bars formed since the chart loaded. */
  ladders: ReadonlyMap<number, FootprintTradeLadder>;
  /** First chart bar time whose trades were all received. */
  tickFrom: number;
};

const CHART_INTRABARS = new WeakMap<Chart, ChartIntrabars>();

const TEXT_COLOR = themeColor("foreground");

function intrabarsFor(
  chart: Chart,
  chartType: ChartType
): ChartIntrabars | undefined {
  const data = CHART_INTRABARS.get(chart);
  return data?.chartType === chartType ? data : undefined;
}

function sameBar(
  left: KLineData | undefined,
  right: KLineData | undefined
): boolean {
  return (
    left === right ||
    (left !== undefined &&
      right !== undefined &&
      left.timestamp === right.timestamp &&
      left.open === right.open &&
      left.high === right.high &&
      left.low === right.low &&
      left.close === right.close)
  );
}

/** The closed chart bars (all but the forming last one), which set the Auto row sizes. */
function closedBars(dataList: readonly KLineData[]): readonly KLineData[] {
  return dataList.length > 1 ? dataList.slice(0, -1) : dataList;
}

type FootprintEntry = {
  bar: KLineData;
  /** The newest intrabar or the trade ladder the footprint was built from. */
  source: KLineData | FootprintTradeLadder;
  count: number;
  rowHeight: number;
  footprint: FootprintBar | null;
};

type FootprintCache = {
  data: ChartIntrabars;
  style: ChartFootprintTypeStyle;
  length: number;
  last: KLineData | undefined;
  entries: Map<number, FootprintEntry>;
  footprints: Map<number, FootprintBar>;
  levels: FootprintLevel[];
};

const FOOTPRINT_CACHES = new WeakMap<Chart, FootprintCache>();

/**
 * The footprint of every chart bar with intrabars (or, with the Ticks source, live trades)
 * and the levels they project. A bar whose bar, intrabars and row height did not change
 * keeps its footprint, so a live trade builds only the forming bar again.
 */
function chartFootprints(
  chart: Chart,
  data: ChartIntrabars,
  style: ChartFootprintTypeStyle
): FootprintCache {
  const dataList = chart.getDataList();
  const last = dataList[dataList.length - 1];
  const cached = FOOTPRINT_CACHES.get(chart);
  if (
    cached !== undefined &&
    cached.data === data &&
    cached.style === style &&
    cached.length === dataList.length &&
    sameBar(cached.last, last)
  ) {
    return cached;
  }
  const previous = cached?.style === style ? cached.entries : undefined;
  const rowHeight = footprintRowHeight(
    style.rowSize,
    closedBars(dataList),
    data.tickSize
  );
  const entries = new Map<number, FootprintEntry>();
  const footprints = new Map<number, FootprintBar>();
  if (rowHeight !== null) {
    const groups = groupIntrabars(
      dataList.map((bar) => bar.timestamp),
      data.bars,
      data.timeframe * 1_000
    );
    dataList.forEach((bar, index) => {
      const ladder =
        style.source === "ticks" && bar.timestamp >= data.tickFrom
          ? data.ladders.get(bar.timestamp)
          : undefined;
      const group = groups[index] ?? [];
      const source = ladder ?? group[group.length - 1];
      if (source === undefined) {
        return;
      }
      const known = previous?.get(bar.timestamp);
      const footprint =
        known !== undefined &&
        known.source === source &&
        known.count === group.length &&
        known.rowHeight === rowHeight &&
        sameBar(known.bar, bar)
          ? known.footprint
          : footprintBar(
              bar,
              ladder === undefined
                ? group.map(intrabarVolume)
                : footprintTradeVolumes(ladder),
              rowHeight,
              style,
              ladder === undefined ? "intrabar" : "ticks"
            );
      entries.set(bar.timestamp, {
        bar,
        source,
        count: group.length,
        rowHeight,
        footprint,
      });
      if (footprint !== null) {
        footprints.set(bar.timestamp, footprint);
      }
    });
  }
  const next: FootprintCache = {
    data,
    style,
    length: dataList.length,
    last,
    entries,
    footprints,
    levels: footprintLevels(dataList, footprints, style),
  };
  FOOTPRINT_CACHES.set(chart, next);
  return next;
}

function paintFootprint({
  ctx,
  chart,
  bounding,
  xAxis,
  yAxis,
  styles,
  color,
  font,
}: MainSeriesPaintContext): void {
  const style = styles.volume_footprint;
  const data = intrabarsFor(chart, "volume_footprint");
  const cache =
    data === undefined ? undefined : chartFootprints(chart, data, style);
  paintSeriesPrimitives(
    ctx,
    footprintGeometry(
      chartIntrabarFrame(chart, bounding, xAxis, yAxis),
      cache?.footprints ?? new Map(),
      cache?.levels ?? [],
      style,
      TEXT_COLOR
    ),
    color,
    font
  );
}

type TpoCache = {
  data: ChartIntrabars;
  style: ChartTpoTypeStyle;
  rowHeight: number | null;
  profiles: TpoProfile[];
};

const TPO_CACHES = new WeakMap<Chart, TpoCache>();

/** Bars the Auto TPO row size reads (`tpoRowHeight` takes the latest 300). */
const TPO_AUTO_ROW_BARS = 300;

function chartTpoProfiles(
  chart: Chart,
  data: ChartIntrabars,
  style: ChartTpoTypeStyle
): TpoProfile[] {
  const rowHeight = tpoRowHeight(
    style.rowSize,
    closedBars(chart.getDataList().slice(-(TPO_AUTO_ROW_BARS + 1))),
    data.tickSize
  );
  const cached = TPO_CACHES.get(chart);
  if (
    cached !== undefined &&
    cached.data === data &&
    cached.style === style &&
    cached.rowHeight === rowHeight
  ) {
    return cached.profiles;
  }
  const profiles =
    rowHeight === null ? [] : tpoProfiles(data.bars, style, rowHeight);
  TPO_CACHES.set(chart, { data, style, rowHeight, profiles });
  return profiles;
}

/**
 * The TPO chart type: the profiles of the loaded block bars, then the price line of the
 * chart bars over them (drawn also while the block bars load).
 */
function paintTpo({
  ctx,
  chart,
  bounding,
  xAxis,
  yAxis,
  frame,
  styles,
  color,
  font,
}: MainSeriesPaintContext): void {
  const data = intrabarsFor(chart, "tpo");
  const profiles =
    data === undefined
      ? []
      : tpoGeometry(
          chartIntrabarFrame(chart, bounding, xAxis, yAxis),
          chartTpoProfiles(chart, data, styles.tpo),
          styles.tpo,
          TEXT_COLOR
        );
  paintSeriesPrimitives(
    ctx,
    [...profiles, ...tpoPriceLineGeometry(frame, styles.tpo)],
    color,
    font
  );
}

type SessionCache = {
  data: ChartIntrabars;
  style: ChartSessionProfileTypeStyle;
  length: number;
  last: KLineData | undefined;
  spans: SpanProfileCache;
  profiles: PriceProfile[];
};

const SESSION_CACHES = new WeakMap<Chart, SessionCache>();

function chartSessionProfiles(
  chart: Chart,
  data: ChartIntrabars,
  style: ChartSessionProfileTypeStyle
): PriceProfile[] {
  const dataList = chart.getDataList();
  const last = dataList[dataList.length - 1];
  const cached = SESSION_CACHES.get(chart);
  if (
    cached !== undefined &&
    cached.data === data &&
    cached.style === style &&
    cached.length === dataList.length &&
    sameBar(cached.last, last)
  ) {
    return cached.profiles;
  }
  const spans = cached?.spans ?? new Map();
  const profiles = sessionProfiles(
    dataList.map((bar) => bar.timestamp),
    data.timeframe * 1_000,
    data.bars,
    style,
    data.tickSize,
    spans
  );
  SESSION_CACHES.set(chart, {
    data,
    style,
    length: dataList.length,
    last,
    spans,
    profiles,
  });
  return profiles;
}

function paintSessionProfile({
  ctx,
  chart,
  bounding,
  xAxis,
  yAxis,
  styles,
  color,
  font,
}: MainSeriesPaintContext): void {
  const data = intrabarsFor(chart, "session_volume_profile");
  if (data === undefined) {
    return;
  }
  const style = styles.session_volume_profile;
  paintSeriesPrimitives(
    ctx,
    sessionProfileGeometry(
      chartIntrabarFrame(chart, bounding, xAxis, yAxis),
      chartSessionProfiles(chart, data, style),
      chart.getDataList(),
      style,
      TEXT_COLOR
    ),
    color,
    font
  );
}

registerMainSeriesPainter("volume_footprint", paintFootprint);
registerMainSeriesPainter("tpo", paintTpo);
registerMainSeriesPainter("session_volume_profile", paintSessionProfile);

// ---------------------------------------------------------------------------------------
// Feeding the intrabar indicators: their calc gets the loaded bars as `extendData`.

type IndicatorCalc = Indicator["calc"];

/** The template calc behind each feeding calc, so a new feed wraps the template again. */
const TEMPLATE_CALCS = new WeakMap<IndicatorCalc, IndicatorCalc>();

/**
 * Gives the indicator `id` on `chart` its lower-timeframe bars: its calc is replaced by one
 * that calls the template calc with `data` as `extendData`. klinecharts deep-merges an
 * `extendData` override into the previous value (arrays by index), so the bars travel in the
 * calc instead; a new calc also makes klinecharts calculate the indicator again.
 */
export function feedIndicator(
  chart: Pick<Chart, "getIndicators" | "overrideIndicator">,
  id: string,
  data: IntrabarIndicatorData | undefined
): IndicatorCalc | null {
  const indicator = chart.getIndicators({ id })[0];
  if (indicator === undefined) {
    return null;
  }
  const template = TEMPLATE_CALCS.get(indicator.calc) ?? indicator.calc;
  const calc: IndicatorCalc =
    data === undefined
      ? template
      : (dataList, current) =>
          template(dataList, { ...current, extendData: data });
  if (calc !== template) {
    TEMPLATE_CALCS.set(calc, template);
  }
  chart.overrideIndicator({ id, name: indicator.name, calc });
  return calc;
}

// ---------------------------------------------------------------------------------------
// The loader.

/** Consumer id of the chart type's bars (indicators use their indicator id). */
const CHART_TYPE_CONSUMER = "chart_type";
/** Wait after the visible range stops changing before loading (unverified). */
const VIEW_DEBOUNCE_MS = 250;
/** Live trades reach the indicators at most this often (unverified); the chart type every frame. */
const INDICATOR_LIVE_MS = 500;

/** One lower-timeframe load and its result. */
type LoadEntry = {
  request: IntrabarRequest;
  /** The request ran to the end of the data: live trades continue it. */
  toEnd: boolean;
  result: LowerTimeframeLoad | null;
  cancelled: boolean;
};

/** Live lower-timeframe bars of one timeframe, from the trades since a load reached the end. */
type LiveSeries = {
  closed: KLineData[];
  current: RealtimeKLineData | null;
  /** The newest loaded bar, which the first live trade of its time continues. */
  lastBar: KLineData | undefined;
};

/** The intrabar request of a chart type; `null` for the types without one. */
function chartTypeRequest(
  chartType: ChartType,
  styles: ChartTypeStyles,
  view: IntrabarView,
  supported: readonly number[]
): IntrabarRequest | null {
  switch (chartType) {
    case "volume_footprint":
      return footprintIntrabarRequest(view, supported);
    case "tpo":
      return tpoIntrabarRequest(view, styles.tpo, supported);
    case "session_volume_profile":
      return sessionIntrabarRequest(view, supported);
    default:
      return null;
  }
}

/** Whether a load of `entry` holds every bar `request` asks for. */
function coversRequest(entry: LoadEntry, request: IntrabarRequest): boolean {
  return (
    !entry.cancelled &&
    entry.result?.failed !== true &&
    entry.request.timeframes.join(",") === request.timeframes.join(",") &&
    entry.request.from <= request.from &&
    (entry.request.to >= request.to || entry.toEnd)
  );
}

function liveBars(series: LiveSeries): KLineData[] {
  return series.current === null
    ? series.closed
    : [...series.closed, series.current];
}

function parseTimeframes(key: string): number[] {
  return key === "" ? [] : key.split(",").map(Number);
}

/** The indicator's inputs as the chart has them (else as stored). */
function indicatorParams(chart: Chart, item: ChartSettingsIndicator): number[] {
  const params =
    chart.getIndicators({ id: item.id })[0]?.calcParams ??
    item.indicator.calcParams ??
    [];
  return params.filter((value): value is number => typeof value === "number");
}

type Consumers = {
  chartType: ChartType;
  styles: ChartTypeStyles;
  indicators: readonly ChartSettingsIndicator[];
};

type Props = {
  /** Exact symbol key the chart's bars load for (the market-data key when there is one). */
  symbolKey: string;
  /** Chart timeframe, seconds. */
  timeframe: number;
  chartType: ChartType;
  styles: ChartTypeStyles;
  /** The symbol's price tick (`price_tick_size`); row sizes in ticks need it. */
  priceTickSize?: number;
  /** Timeframes the symbol has bars for (`supported_timeframes`); omitted: every one. */
  supportedTimeframes?: readonly number[];
  /** Replay or backtest end, ms: no bar or trade at or after it is used. */
  timeEndLoader?: number;
  /** Live trades extend the lower-timeframe bars (default on). */
  enableRealTime?: boolean;
  /** The chart's indicators; those reading lower-timeframe bars get them. */
  indicators: readonly ChartSettingsIndicator[];
};

/**
 * Loads the lower-timeframe bars of the volume-based chart types (Volume footprint, Time
 * price opportunity, Session volume profile) and of the indicators that read them (the
 * volume profile indicators, Volume delta, Cumulative volume delta): for the visible bars plus
 * one screen on each side, paged through the bars query cache with the request budget
 * (`loadLowerTimeframeBars`), extended by the live trades. The chart type's painter and
 * the indicators draw from them. Renders nothing.
 */
export function IntrabarDataLoader({
  symbolKey,
  timeframe,
  chartType,
  styles,
  priceTickSize,
  supportedTimeframes,
  timeEndLoader,
  enableRealTime = true,
  indicators,
}: Props) {
  const chart = useChart();
  const queryClient = useQueryClient();
  const adapter = useKLineChartDataAdapter();
  const consumersRef = useRef<Consumers>({ chartType, styles, indicators });
  const replanRef = useRef<(() => void) | null>(null);
  const supportedKey = (supportedTimeframes ?? []).join(",");
  const tickSize =
    priceTickSize !== undefined && priceTickSize > 0 ? priceTickSize : null;

  useEffect(() => {
    consumersRef.current = { chartType, styles, indicators };
    replanRef.current?.();
  }, [chartType, styles, indicators]);

  useEffect(() => {
    if (!chart) {
      return;
    }
    const supported = parseTimeframes(supportedKey);
    const intervalMs = timeframe * 1_000;
    const loads = new Map<string, LoadEntry>();
    let assigned = new Map<string, LoadEntry>();
    const live = new Map<number, LiveSeries>();
    const ladders = new Map<number, FootprintTradeLadder>();
    let tickFrom = Number.POSITIVE_INFINITY;
    const fed = new Map<
      string,
      { calc: IndicatorCalc; data: IntrabarIndicatorData }
    >();
    const indicatorData = new WeakMap<
      readonly KLineData[],
      IntrabarIndicatorData
    >();
    let disposed = false;
    let lastViewKey = "";
    let viewFrame: number | null = null;
    let viewTimer: ReturnType<typeof setTimeout> | null = null;
    let publishFrame: number | null = null;
    let indicatorTimer: ReturnType<typeof setTimeout> | null = null;
    let lastIndicatorPublish = 0;
    // The forecast start the last publish cut the shown bars at (`null`: no forecast candles).
    let publishedStart = forecastStart(chart.getDataList());
    let startQueued = false;

    const fetchPage = cachedBarsFetch(queryClient, adapter.loadBars, symbolKey);

    // The real bars only: forecast candles have no lower-timeframe bars, so every request
    // ends at the last real bar.
    const readView = (): IntrabarView | null => {
      const list = chart.getDataList();
      const real = realBarCount(list);
      const bars = real === list.length ? list : list.slice(0, real);
      const last = bars[bars.length - 1];
      if (last === undefined) {
        return null;
      }
      const visible = chart.getVisibleRange();
      const end = last.timestamp + intervalMs;
      return {
        timeframe,
        bars,
        from: Math.min(visible.from, real),
        to: Math.min(visible.to, real),
        end: timeEndLoader === undefined ? end : Math.min(end, timeEndLoader),
      };
    };

    // The lower-timeframe bars and the trade ladders the painters and indicators get: none at
    // or after the first forecast candle, so a forecast candle never takes real intrabars or
    // trades. The loader keeps them all, so they are back once the forecast leaves.
    const shownIntrabars = (
      bars: readonly KLineData[]
    ): readonly KLineData[] => {
      const start = forecastStart(chart.getDataList());
      return start === null
        ? bars
        : bars.filter(({ timestamp }) => timestamp < start);
    };
    const shownLadders = (): ReadonlyMap<number, FootprintTradeLadder> => {
      const start = forecastStart(chart.getDataList());
      return start === null
        ? ladders
        : new Map([...ladders].filter(([barTime]) => barTime < start));
    };

    // The main series' redraws are counted per chart: the legend asks for them too.
    const redraw = () => redrawMainSeries(chart);

    const entryBars = (entry: LoadEntry): readonly KLineData[] | null => {
      if (entry.result === null) {
        return null;
      }
      const newest = entry.result.segments[0];
      const series =
        entry.toEnd && newest !== undefined
          ? live.get(newest.timeframe)
          : undefined;
      return shownIntrabars(
        series === undefined
          ? entry.result.bars
          : mergeLiveBars(entry.result.bars, liveBars(series))
      );
    };

    const publishChartType = () => {
      const entry = assigned.get(CHART_TYPE_CONSUMER);
      if (entry === undefined) {
        if (CHART_INTRABARS.delete(chart)) {
          redraw();
        }
        return;
      }
      const bars = entryBars(entry);
      if (bars === null) {
        return;
      }
      CHART_INTRABARS.set(chart, {
        chartType: consumersRef.current.chartType,
        timeframe,
        bars,
        tickSize,
        ladders: shownLadders(),
        tickFrom,
      });
      redraw();
    };

    const publishIndicators = () => {
      lastIndicatorPublish = Date.now();
      for (const [id, entry] of assigned) {
        const bars = id === CHART_TYPE_CONSUMER ? null : entryBars(entry);
        if (bars === null) {
          continue;
        }
        const data = indicatorData.get(bars) ?? {
          bars,
          timeframe:
            entry.result?.segments[0]?.timeframe ??
            entry.request.timeframes[0] ??
            timeframe,
          tickSize,
        };
        indicatorData.set(bars, data);
        const current = chart.getIndicators({ id })[0];
        const previous = fed.get(id);
        if (
          current !== undefined &&
          (previous === undefined ||
            previous.data !== data ||
            previous.calc !== current.calc)
        ) {
          const calc = feedIndicator(chart, id, data);
          if (calc !== null) {
            fed.set(id, { calc, data });
          }
        }
      }
      for (const id of [...fed.keys()]) {
        if (!assigned.has(id)) {
          fed.delete(id);
          feedIndicator(chart, id, undefined);
        }
      }
    };

    const publish = (now: boolean) => {
      publishedStart = forecastStart(chart.getDataList());
      publishChartType();
      const wait = INDICATOR_LIVE_MS - (Date.now() - lastIndicatorPublish);
      if (now || wait <= 0) {
        publishIndicators();
      } else if (indicatorTimer === null) {
        indicatorTimer = setTimeout(() => {
          indicatorTimer = null;
          if (!disposed) {
            publishIndicators();
          }
        }, wait);
      }
    };

    const startLoad = (request: IntrabarRequest, end: number): LoadEntry => {
      const entry: LoadEntry = {
        request,
        toEnd: request.to >= end,
        result: null,
        cancelled: false,
      };
      loads.set(
        `${request.timeframes.join(",")}|${request.from}|${request.to}`,
        entry
      );
      void loadLowerTimeframeBars({
        fetchPage,
        timeframes: request.timeframes,
        from: request.from,
        to: request.to,
        isCancelled: () => disposed || entry.cancelled,
      }).then((result) => {
        if (disposed || entry.cancelled) {
          return;
        }
        entry.result = result;
        const newest = result.segments[0];
        if (
          entry.toEnd &&
          enableRealTime &&
          newest !== undefined &&
          !live.has(newest.timeframe)
        ) {
          live.set(newest.timeframe, {
            closed: [],
            current: null,
            lastBar: newest.bars[newest.bars.length - 1],
          });
        }
        publish(true);
      });
      return entry;
    };

    const replan = () => {
      const view = readView();
      if (view === null || disposed) {
        return;
      }
      const consumers = consumersRef.current;
      const requests = new Map<string, IntrabarRequest>();
      const typeRequest = chartTypeRequest(
        consumers.chartType,
        consumers.styles,
        view,
        supported
      );
      if (typeRequest !== null) {
        requests.set(CHART_TYPE_CONSUMER, typeRequest);
      }
      for (const item of consumers.indicators) {
        const name = item.indicator.name;
        const request = INTRABAR_INDICATOR_NAMES.has(name)
          ? intrabarIndicatorRequest(
              name,
              indicatorParams(chart, item),
              view,
              supported
            )
          : null;
        if (request !== null) {
          requests.set(item.id, request);
        }
      }
      const next = new Map<string, LoadEntry>();
      for (const [consumer, request] of requests) {
        const current = assigned.get(consumer);
        const reused =
          current !== undefined && coversRequest(current, request)
            ? current
            : [...loads.values()].find((entry) =>
                coversRequest(entry, request)
              );
        next.set(consumer, reused ?? startLoad(request, view.end));
      }
      assigned = next;
      const used = new Set(assigned.values());
      for (const [key, entry] of loads) {
        if (!used.has(entry)) {
          entry.cancelled = true;
          loads.delete(key);
        }
      }
      publish(true);
    };

    // Forecast candles entering or leaving the data (or a new start) cut the shown bars again at
    // once: in a microtask right after klinecharts took the new data, so the first frame that
    // shows it draws no forecast candle with real intrabars or trades, and no real bar without
    // them. The view's own reload below waits for the view to settle.
    const followForecastStart = () => {
      if (
        startQueued ||
        forecastStart(chart.getDataList()) === publishedStart
      ) {
        return;
      }
      startQueued = true;
      queueMicrotask(() => {
        startQueued = false;
        if (
          !disposed &&
          forecastStart(chart.getDataList()) !== publishedStart
        ) {
          publish(true);
        }
      });
    };

    const onVisibleRangeChange = () => {
      followForecastStart();
      if (viewFrame !== null) {
        return;
      }
      viewFrame = requestAnimationFrame(() => {
        viewFrame = null;
        const view = readView();
        if (view === null) {
          return;
        }
        const key = [
          view.from,
          view.to,
          view.bars.length,
          view.bars[0]?.timestamp,
          view.end,
        ].join("|");
        if (key === lastViewKey) {
          return;
        }
        lastViewKey = key;
        if (viewTimer !== null) {
          clearTimeout(viewTimer);
        }
        viewTimer = setTimeout(() => {
          viewTimer = null;
          replan();
        }, VIEW_DEBOUNCE_MS);
      });
    };

    const schedulePublish = () => {
      if (publishFrame === null) {
        publishFrame = requestAnimationFrame(() => {
          publishFrame = null;
          publish(false);
        });
      }
    };

    const onTrade = (trade: WebsocketTradeEvent) => {
      if (
        trade.symbol !== symbolKey ||
        (timeEndLoader !== undefined && trade.trade_time >= timeEndLoader)
      ) {
        return;
      }
      for (const [seriesTimeframe, series] of live) {
        const update = applyRealtimeTradeUpdate({
          currentCandle: series.current,
          trade,
          timeframe: seriesTimeframe,
          symbolKey,
          lastBar: series.lastBar,
        });
        if (update.ignored) {
          continue;
        }
        if (update.flushedCandle !== undefined) {
          series.closed.push(update.flushedCandle);
        }
        series.current = update.currentCandle;
      }
      if (consumersRef.current.chartType === "volume_footprint") {
        const barTime = Math.floor(trade.trade_time / intervalMs) * intervalMs;
        if (tickFrom === Number.POSITIVE_INFINITY) {
          // The bar of the first trade started before the chart loaded.
          tickFrom = barTime + intervalMs;
        }
        if (barTime >= tickFrom) {
          // A new ladder object per trade, so the painter builds this bar again.
          ladders.set(barTime, new Map(ladders.get(barTime) ?? []));
          addFootprintTrade(
            ladders,
            barTime,
            trade.price,
            trade.quantity,
            !trade.was_buyer_maker
          );
        }
      }
      schedulePublish();
    };

    replanRef.current = replan;
    chart.subscribeAction("onVisibleRangeChange", onVisibleRangeChange);
    const unsubscribeTrade = enableRealTime
      ? adapter.subscribeTrade?.(symbolKey, onTrade)
      : undefined;
    onVisibleRangeChange();

    return () => {
      disposed = true;
      replanRef.current = null;
      chart.unsubscribeAction("onVisibleRangeChange", onVisibleRangeChange);
      unsubscribeTrade?.();
      for (const frame of [viewFrame, publishFrame]) {
        if (frame !== null) {
          cancelAnimationFrame(frame);
        }
      }
      for (const timer of [viewTimer, indicatorTimer]) {
        if (timer !== null) {
          clearTimeout(timer);
        }
      }
      for (const entry of loads.values()) {
        entry.cancelled = true;
      }
      for (const id of fed.keys()) {
        feedIndicator(chart, id, undefined);
      }
      CHART_INTRABARS.delete(chart);
      redraw();
    };
  }, [
    chart,
    queryClient,
    adapter,
    symbolKey,
    timeframe,
    timeEndLoader,
    enableRealTime,
    supportedKey,
    tickSize,
  ]);

  return null;
}
