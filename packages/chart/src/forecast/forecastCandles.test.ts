import assert from "node:assert/strict";
import { test } from "node:test";

import type { KLineData } from "klinecharts";

import { aggregateBars } from "../data/aggregateBars";
import { toHeikinAshi } from "../display/heikinAshi";
import { rangeVolume } from "../drawings/geometry/measurers";
import { positionOutcome } from "../drawings/geometry/positionTools";
import {
  FORECAST_PAGE_CANDLES,
  drawnCandlesAhead,
  forecastCandlePage,
  forecastCandlesAhead,
  forecastCandleSpan,
  forecastNextPageEnd,
  forecastReachEnd,
  forecastWindowEnd,
  type ForecastCandleSpan,
  type ForecastSource,
} from "./forecastCandles";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** 2026-03-02 00:00 UTC, a Monday. */
const MONDAY = Date.UTC(2026, 2, 2);
const TEN = MONDAY + 10 * HOUR;

type Source = Pick<ForecastSource, "timeframe" | "origin" | "real" | "minutes">;

/** A 1m bar opening at `timestamp`: high and low one above and below, volume split 1:2. */
function minute(timestamp: number, open: number, close: number): KLineData {
  return {
    timestamp,
    open,
    high: Math.max(open, close) + 1,
    low: Math.min(open, close) - 1,
    close,
    volume: 3,
    buy: 1,
    sell: 2,
  };
}

/** `bars` as the forecast's minutes of a source: each one a forecast candle. */
function forecastMinutes(bars: readonly KLineData[]): KLineData[] {
  return bars.map((bar) => ({ ...bar, forecast: true }));
}

/** 1m bars from `start`, closing at `first`, `first + step`, …; each opens at the last close. */
function minutes(
  start: number,
  count: number,
  first: number,
  step = 1
): KLineData[] {
  return Array.from({ length: count }, (_, index) =>
    minute(
      start + index * MINUTE,
      first + (index - 1) * step,
      first + index * step
    )
  );
}

function spanOf(source: Source, anchor: number): ForecastCandleSpan {
  const span = forecastCandleSpan(source, anchor);
  assert.ok(span !== null, "a source with forecast minutes has a span");
  return span;
}

/** Every candle of the span in one page. */
function allCandles(source: Source, anchor: number): KLineData[] {
  const span = spanOf(source, anchor);
  return forecastCandlePage(source, span, span.from, span.end);
}

/** The candles of the span page by page, the page sizes (in candles) taken in turn. */
function pagedCandles(
  source: Source,
  span: ForecastCandleSpan,
  sizes: readonly number[]
): KLineData[] {
  const candles: KLineData[] = [];
  let start = span.from;
  let turn = 0;
  while (start < span.end) {
    const size = sizes[turn % sizes.length] ?? 1;
    const stop = Math.min(span.end, start + size * span.periodMs);
    candles.push(...forecastCandlePage(source, span, start, stop));
    start = stop;
    turn += 1;
  }
  return candles;
}

/**
 * One aggregation pass over the real minutes from H and all forecast minutes on the span's
 * grid: the candles a page cut must not change.
 */
function onePass(source: Source, span: ForecastCandleSpan): KLineData[] {
  const gridOf = (time: number) =>
    span.anchor +
    Math.floor((time - span.anchor) / span.periodMs) * span.periodMs;
  return aggregateBars(
    [
      ...source.real.filter(({ timestamp }) => timestamp >= span.from),
      ...source.minutes,
    ],
    source.timeframe,
    gridOf
  ).map((bar) => ({ ...bar, forecast: true }));
}

test("on 1m every forecast minute is a candle from the minute after the origin", () => {
  const forecast = forecastMinutes(minutes(TEN + MINUTE, 3, 50));
  const source: Source = {
    timeframe: 60,
    origin: { time: TEN, price: 49 },
    real: [],
    minutes: forecast,
  };
  const span = spanOf(source, TEN);
  const candles = forecastCandlePage(source, span, span.from, span.end);

  assert.equal(span.from, TEN + MINUTE);
  assert.equal(span.end, TEN + 4 * MINUTE);
  assert.deepEqual(
    candles.map(({ timestamp, close }) => [timestamp, close]),
    [
      [TEN + MINUTE, 50],
      [TEN + 2 * MINUTE, 51],
      [TEN + 3 * MINUTE, 52],
    ]
  );
  assert.ok(
    candles.every((candle, index) => candle === forecast[index]),
    "the forecast minutes themselves, with no copy"
  );
});

test("mid bar the first candle mixes the bar's real minutes with the forecast's; the last may be partial", () => {
  // 1h chart, origin 10:37: real minutes 09:38 … 10:37 (closing 1 … 60), forecast from 10:38.
  const candles = allCandles(
    {
      timeframe: 3_600,
      origin: { time: TEN + 37 * MINUTE, price: 60 },
      real: minutes(TEN - 22 * MINUTE, 60, 1),
      minutes: forecastMinutes(minutes(TEN + 38 * MINUTE, 112, 200, -1)),
    },
    TEN
  );

  assert.deepEqual(
    candles.map(({ timestamp }) => timestamp),
    [TEN, TEN + HOUR, TEN + 2 * HOUR],
    "from the bar that holds 10:38, on the newest bar's grid"
  );
  const [mixed, full, partial] = candles;
  // 10:00 … 10:37 real (closing 23 … 60), 10:38 … 10:59 forecast (closing 200 … 179).
  assert.deepEqual(mixed, {
    timestamp: TEN,
    open: 22,
    high: 202,
    low: 21,
    close: 179,
    volume: 60 * 3,
    buy: 60,
    sell: 120,
    forecast: true,
  });
  assert.equal(full?.open, 179);
  assert.equal(full?.close, 119);
  assert.equal(full?.volume, 60 * 3);
  // 12:00 … 12:29: the forecast ends inside the bar.
  assert.equal(partial?.close, 89);
  assert.equal(partial?.volume, 30 * 3);
  assert.ok(candles.every(({ forecast }) => forecast === true));
});

test("an origin on a bar's last minute starts the forecast on the next bar, no real minute in it", () => {
  const candles = allCandles(
    {
      timeframe: 3_600,
      origin: { time: TEN + 59 * MINUTE, price: 60 },
      real: minutes(TEN, 60, 1),
      minutes: forecastMinutes(minutes(TEN + HOUR, 5, 100)),
    },
    TEN
  );

  assert.equal(candles.length, 1);
  assert.equal(candles[0]?.timestamp, TEN + HOUR);
  assert.equal(candles[0]?.open, 99);
  assert.equal(candles[0]?.volume, 5 * 3);
});

test("weekly candles follow the newest bar's Monday grid, not the epoch's Thursday weeks", () => {
  const wednesday = MONDAY + 2 * DAY + 12 * HOUR;
  const nextMonday = MONDAY + 7 * DAY;
  const candles = allCandles(
    {
      timeframe: 604_800,
      origin: { time: wednesday, price: 10 },
      real: [
        // Before the week: left out.
        minute(MONDAY - MINUTE, 1, 2),
        minute(MONDAY, 5, 6),
        minute(wednesday, 6, 10),
      ],
      minutes: forecastMinutes([
        minute(wednesday + MINUTE, 10, 11),
        minute(nextMonday - MINUTE, 11, 12),
        minute(nextMonday, 12, 13),
      ]),
    },
    MONDAY - 7 * DAY
  );

  assert.deepEqual(
    candles.map(({ timestamp, open, close, volume }) => [
      timestamp,
      open,
      close,
      volume,
    ]),
    [
      [MONDAY, 5, 12, 4 * 3],
      [nextMonday, 12, 13, 3],
    ]
  );
});

/** A forecast on `timeframe` from `origin`, with the real minutes of the bar it starts in. */
function sourceOf(
  timeframe: number,
  origin: number,
  forecastCount: number,
  everyMinutes = 1
): Source {
  const start = origin + MINUTE;
  const periodMs = timeframe * 1_000;
  const realCount = timeframe === 60 ? 0 : periodMs / MINUTE;
  return {
    timeframe,
    origin: { time: origin, price: 50 },
    real: minutes(start - realCount * MINUTE, realCount, 40, 0.5),
    minutes: forecastMinutes(
      Array.from({ length: forecastCount }, (_, index) =>
        minute(
          start + index * everyMinutes * MINUTE,
          50 + Math.sin(index) * 5,
          50 + Math.sin(index + 1) * 5
        )
      )
    ),
  };
}

test("pages cut at grid times join to the candles of one pass, whatever the page sizes", () => {
  const cases: { name: string; source: Source; anchor: number }[] = [
    { name: "1m", source: sourceOf(60, TEN, 37), anchor: TEN },
    {
      name: "5m, origin mid bar",
      source: sourceOf(300, TEN + 7 * MINUTE, 61),
      anchor: TEN,
    },
    {
      name: "1h, origin mid bar",
      source: sourceOf(3_600, TEN + 37 * MINUTE, 400),
      anchor: TEN,
    },
    {
      name: "1D, origin mid day",
      source: sourceOf(86_400, TEN + 37 * MINUTE, 600, 13),
      anchor: MONDAY,
    },
    {
      name: "1W on the newest bar's Monday grid",
      source: sourceOf(604_800, MONDAY + 2 * DAY + 12 * HOUR, 700, 61),
      anchor: MONDAY - 7 * DAY,
    },
  ];
  for (const { name, source, anchor } of cases) {
    const span = spanOf(source, anchor);
    const reference = onePass(source, span);
    assert.ok(reference.length > 3, `${name}: several candles`);
    assert.deepEqual(
      forecastCandlePage(source, span, span.from, span.end),
      reference,
      `${name}: one page`
    );
    for (const sizes of [[1], [2], [3], [1, 2, 3]]) {
      assert.deepEqual(
        pagedCandles(source, span, sizes),
        reference,
        `${name}: pages of ${sizes.join(", ")} candles`
      );
    }
    const last = reference[reference.length - 1];
    assert.equal(
      span.end,
      (last?.timestamp ?? 0) + span.periodMs,
      `${name}: the span ends after the last candle`
    );
  }
});

test("on 1m a page is the forecast minutes of its times, the same objects", () => {
  const source = sourceOf(60, TEN, 20);
  const span = spanOf(source, TEN);
  const page = forecastCandlePage(
    source,
    span,
    span.from + 5 * MINUTE,
    span.from + 9 * MINUTE
  );

  assert.deepEqual(page, source.minutes.slice(5, 9));
  assert.ok(
    page.every((candle, index) => candle === source.minutes[5 + index])
  );
});

test("a span needs forecast minutes", () => {
  assert.equal(
    forecastCandleSpan(
      { timeframe: 60, origin: { time: TEN, price: 1 }, minutes: [] },
      TEN
    ),
    null
  );
});

const HOURLY: ForecastCandleSpan = {
  periodMs: HOUR,
  anchor: TEN,
  from: TEN,
  end: TEN + 2_000 * HOUR,
};

test("the data's forecast candles cover the view and one page more, and keep the pages loaded before", () => {
  const page = FORECAST_PAGE_CANDLES * HOUR;

  assert.equal(
    forecastWindowEnd(HOURLY, 38, null),
    TEN + 38 * HOUR + page,
    "the view's 38 candles from H, then a page"
  );
  assert.equal(
    forecastWindowEnd(HOURLY, -120, null),
    TEN + page,
    "a view left of H: one page"
  );
  assert.equal(
    forecastWindowEnd(HOURLY, 38, TEN + 1_500 * HOUR),
    TEN + 1_500 * HOUR,
    "pages a scroll loaded stay"
  );
  assert.equal(
    forecastWindowEnd(HOURLY, 38, TEN + 3_000 * HOUR),
    HOURLY.end,
    "a shorter forecast clips them to its end"
  );
  assert.equal(
    forecastWindowEnd({ ...HOURLY, end: TEN + 10 * HOUR }, 38, null),
    TEN + 10 * HOUR,
    "a short forecast is loaded whole"
  );
});

test("the next page follows the loaded candles up to the forecast end", () => {
  const page = FORECAST_PAGE_CANDLES * HOUR;

  assert.equal(forecastNextPageEnd(HOURLY, TEN + page), TEN + 2 * page);
  assert.equal(
    forecastNextPageEnd(HOURLY, HOURLY.end - 3 * HOUR),
    HOURLY.end,
    "the last page ends at the forecast end"
  );
});

test("a jump to a time loads the candles up to it, a pane after it and one page more", () => {
  const page = FORECAST_PAGE_CANDLES * HOUR;
  const time = TEN + 700 * HOUR + 25 * MINUTE;

  assert.equal(
    forecastReachEnd(HOURLY, time, 96),
    TEN + 700 * HOUR + 97 * HOUR + page,
    "from the candle that holds the time"
  );
  assert.equal(
    forecastReachEnd(HOURLY, TEN - 5 * HOUR, 96),
    TEN + 97 * HOUR + page,
    "a time before H counts from H"
  );
  assert.equal(
    forecastReachEnd(HOURLY, HOURLY.end - HOUR, 96),
    HOURLY.end,
    "at most the forecast end"
  );
});

/**
 * A source of `count` forecast minutes from the minute after `origin` whose closes rise by 0.01
 * a minute from 50, each minute with its own volume (1 to 7); the real minutes as `sourceOf`.
 */
function risingSource(
  timeframe: number,
  origin: number,
  count: number
): Source {
  const base = sourceOf(timeframe, origin, 0);
  return {
    ...base,
    minutes: forecastMinutes(
      minutes(origin + MINUTE, count, 50, 0.01).map((bar, index) => ({
        ...bar,
        volume: 1 + (index % 7),
      }))
    ),
  };
}

/** The candles of `list` that open in [from, to]. */
function opening(
  list: readonly KLineData[],
  from: number,
  to: number
): KLineData[] {
  return list.filter(({ timestamp }) => timestamp >= from && timestamp <= to);
}

/**
 * 1m, 5m and 1h with the origin mid bar: the data holds the candles of the first ten bars
 * (`until`), and a drawing's range runs from the eighth bar (mid bar above 1m) to the 41st.
 */
const AHEAD_CASES = [
  { name: "1m", source: risingSource(60, TEN, 3_000) },
  {
    name: "5m, origin mid bar",
    source: risingSource(300, TEN + 7 * MINUTE, 3_000),
  },
  {
    name: "1h, origin mid bar",
    source: risingSource(3_600, TEN + 37 * MINUTE, 3_000),
  },
].map(({ name, source }) => {
  const span = spanOf(source, TEN);
  const inBar = span.periodMs > MINUTE ? 2 * MINUTE : 0;
  return {
    name,
    source,
    span,
    all: allCandles(source, TEN),
    until: span.from + 10 * span.periodMs,
    from: span.from + 7 * span.periodMs + inBar,
    to: span.from + 40 * span.periodMs + inBar,
  };
});

test("the candles ahead of the loaded pages in a range are the whole forecast's candles there", () => {
  for (const { name, source, span, all, until, from, to } of AHEAD_CASES) {
    assert.deepEqual(
      forecastCandlesAhead(source, span, until, from, to),
      opening(all, until, to),
      `${name}: from the data's end to the range's end`
    );
    assert.deepEqual(
      forecastCandlesAhead(source, span, until, until + 3 * span.periodMs, to),
      opening(all, until + 3 * span.periodMs, to),
      `${name}: a range that starts after the data's end`
    );
    assert.deepEqual(
      forecastCandlesAhead(source, span, until, from, span.end + 10 * HOUR),
      opening(all, until, span.end),
      `${name}: at most up to the forecast end`
    );
    assert.deepEqual(
      forecastCandlesAhead(source, span, until, from, until - 1),
      [],
      `${name}: none for a range inside the data`
    );
  }
});

test("a position and a range over the data's candles and the candles ahead count as over the whole forecast", () => {
  for (const { name, source, span, all, until, from, to } of AHEAD_CASES) {
    // The data's bars of the range, then the candles not loaded yet.
    const bars = [
      ...opening(all, from, until - 1),
      ...forecastCandlesAhead(source, span, until, from, to),
    ];
    const touched = all[30];
    assert.ok(touched !== undefined, `${name}: a candle after the data's end`);
    const levels = { entry: 50, profit: touched.high, stop: 0 };
    const whole = positionOutcome("longPosition", levels, all, from, to);
    assert.deepEqual(
      whole,
      { kind: "profit", price: touched.high, timestamp: touched.timestamp },
      `${name}: the profit is touched after the data's end`
    );
    assert.deepEqual(
      positionOutcome("longPosition", levels, bars, from, to),
      whole,
      `${name}: the same outcome`
    );
    const loaded = rangeVolume(opening(all, 0, until - 1), from, to);
    const volume = rangeVolume(all, from, to);
    assert.notEqual(volume, loaded, `${name}: the range reaches past the data`);
    assert.equal(
      rangeVolume(bars, from, to),
      volume,
      `${name}: the same volume`
    );
  }
});

test("Heikin Ashi candles ahead continue the chain the data's candles hold", () => {
  for (const { name, source, span, all, until, from, to } of AHEAD_CASES) {
    // The chain from the last real bar's Heikin Ashi open and close over every candle.
    const chain = toHeikinAshi(all, { open: 49.5, close: 49.8 });
    const last = opening(chain, 0, until - 1).at(-1);
    const prices = ({
      timestamp,
      open,
      high,
      low,
      close,
      volume,
    }: KLineData) => ({
      timestamp,
      open,
      high,
      low,
      close,
      volume,
    });
    assert.deepEqual(
      drawnCandlesAhead(source, span, until, from, to, { previous: last }),
      opening(chain, until, to).map(prices),
      `${name}: the chain's prices, exactly`
    );
    assert.deepEqual(
      drawnCandlesAhead(source, span, until, until + 3 * span.periodMs, to, {
        previous: last,
      }),
      opening(chain, until + 3 * span.periodMs, to).map(prices),
      `${name}: also for a range after the data's end`
    );
    assert.deepEqual(
      drawnCandlesAhead(source, span, until, from, to, null),
      forecastCandlesAhead(source, span, until, from, to),
      `${name}: without Heikin Ashi, the candles themselves`
    );
  }
});
