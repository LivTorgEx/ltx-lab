// Session volume profile (TradingView chart type, support article 43000745275) and the
// shared parts of the volume profile indicators (`indicators/volumeProfiles.ts`): volume
// profiles per session or period from lower-timeframe bars, their developing POC and value
// area, lines extended until a bar crosses them, and the histogram shapes.
import {
  calendarPeriodStart,
  volumeProfileFromBars,
  type VolumeProfileBar,
  type VolumeProfileRow,
  type VolumeProfileRowsLayout,
} from "@ltx-lab/ta";

import type { ChartSessionProfileTypeStyle } from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import type { SeriesPrimitive } from "./seriesGeometry";
import {
  formatProfileVolume,
  intrabarWindow,
  sessionProfileTimeframe,
  type IntrabarFrame,
  type IntrabarRequest,
  type IntrabarView,
} from "./lowerTimeframes";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

/** "The total limit of histogram rows is always under 6,000" (TradingView docs). */
export const PROFILE_MAX_ROWS = 6_000;

/** A lower-timeframe bar a profile reads. */
export type ProfileBar = VolumeProfileBar & { timestamp: number };

/** How each row shows its volume (TradingView docs, "Volume": Up/Down, Total, Delta). */
export type ProfileVolumeMode = ChartSessionProfileTypeStyle["volume"];

/** The ta rows layout of a stored "Rows Layout" and "Row Size". */
export function profileRowsLayout(
  layout: ChartSessionProfileTypeStyle["rowsLayout"]
): VolumeProfileRowsLayout {
  switch (layout.kind) {
    case "rows":
      return {
        kind: "numberOfRows",
        rows: Math.max(1, Math.round(layout.rows)),
      };
    case "ticks":
      return {
        kind: "ticksPerRow",
        ticks: Math.max(1, Math.round(layout.ticksPerRow)),
      };
  }
}

/** Point of control and value-area prices after a chart bar closed. */
export type DevelopingLevel = {
  /** Time of the chart bar. */
  time: number;
  poc: number;
  vah: number;
  val: number;
};

/** A volume profile over a span of time. */
export type PriceProfile = {
  /** Span, ms; `end` exclusive. */
  start: number;
  end: number;
  /** Rows from the bottom up. */
  rows: VolumeProfileRow[];
  poc: number | null;
  /** Value area rows. */
  valueArea: { low: number; high: number } | null;
  /** Developing POC and value area after each chart bar of the span (when asked for). */
  developing: DevelopingLevel[];
};

export type PriceProfileOptions = {
  layout: VolumeProfileRowsLayout;
  tickSize: number | null;
  valueAreaPercent: number;
};

function rowMiddle(row: VolumeProfileRow): number {
  return (row.low + row.high) / 2;
}

/**
 * The profile of `bars` (oldest first) over `start` to `end`: rows from their lowest low to
 * their highest high, up volume when a bar closes at or above its open (TradingView help
 * 43000502040), spread over the rows by overlap (TradingView docs). With `developingTimes`
 * (chart bar times, oldest first) also the developing POC and value area after each of those
 * bars, from the bars up to its end (`interval` ms after its time). `null` without bars or over
 * the row limit.
 */
export function priceProfile(
  bars: readonly ProfileBar[],
  start: number,
  end: number,
  options: PriceProfileOptions,
  developingTimes: readonly number[] = [],
  interval: number = 0
): PriceProfile | null {
  const profileOptions = {
    layout: options.layout,
    tickSize: options.tickSize ?? undefined,
    upBarRule: "closeAtOrAboveOpen" as const,
  };
  const profile = volumeProfileFromBars(bars, profileOptions);
  if (profile === undefined || profile.grid.rowCount > PROFILE_MAX_ROWS) {
    return null;
  }
  const valueArea = profile.valueArea(options.valueAreaPercent);
  const developing: DevelopingLevel[] = [];
  let count = 0;
  for (const time of developingTimes) {
    while (
      count < bars.length &&
      (bars[count]?.timestamp ?? 0) < time + interval
    ) {
      count += 1;
    }
    const partial = volumeProfileFromBars(bars.slice(0, count), profileOptions);
    const area = partial?.valueArea(options.valueAreaPercent);
    const rows = partial?.rows() ?? [];
    const poc = area === undefined ? undefined : rows[area.poc];
    const vah = area === undefined ? undefined : rows[area.high];
    const val = area === undefined ? undefined : rows[area.low];
    if (poc !== undefined && vah !== undefined && val !== undefined) {
      developing.push({
        time,
        poc: rowMiddle(poc),
        vah: vah.high,
        val: val.low,
      });
    }
  }
  return {
    start,
    end,
    rows: profile.rows(),
    poc: profile.pointOfControl() ?? null,
    valueArea:
      valueArea === undefined
        ? null
        : { low: valueArea.low, high: valueArea.high },
    developing,
  };
}

/**
 * Units of the Periodic volume profile's "Period" (TradingView help 43000703071; Bar is
 * counted by index).
 */
export type ProfilePeriodUnit = "minute" | "hour" | "day" | "week" | "month";

const UNIT_MS: Readonly<Record<Exclude<ProfilePeriodUnit, "month">, number>> = {
  minute: MINUTE_MS,
  hour: HOUR_MS,
  day: DAY_MS,
  week: WEEK_MS,
};

/**
 * Start of the profile period of `time`: `count` units counted from the start of the year,
 * so "Profiles are aligned by the beginning of the year" and each "will stop calculating at
 * the end of the year" (TradingView help 43000703071). Weeks start on Monday; the first
 * period of a year starts on 1 January.
 */
export function profilePeriodStart(
  time: number,
  unit: ProfilePeriodUnit,
  count: number
): number {
  const size = Math.max(1, Math.round(count));
  const yearStart = calendarPeriodStart(time, "year");
  switch (unit) {
    case "month": {
      const date = new Date(time);
      return Date.UTC(
        date.getUTCFullYear(),
        Math.floor(date.getUTCMonth() / size) * size,
        1
      );
    }
    case "week": {
      const firstWeek = calendarPeriodStart(yearStart, "week");
      const index = Math.floor((time - firstWeek) / WEEK_MS);
      return Math.max(
        yearStart,
        firstWeek + Math.floor(index / size) * size * WEEK_MS
      );
    }
    case "minute":
    case "hour":
    case "day": {
      const span = UNIT_MS[unit] * size;
      return yearStart + Math.floor((time - yearStart) / span) * span;
    }
  }
}

/** The session of `time`: the UTC day (24x7 markets: the day is the session). */
export function sessionStart(time: number): number {
  return calendarPeriodStart(time, "day");
}

/** Chart bars grouped into consecutive periods. */
export type ProfileSpan = {
  start: number;
  /** Exclusive: the next period's first bar, or the last bar's end. */
  end: number;
  /** Times of the chart bars of the period. */
  barTimes: number[];
};

/**
 * The chart bars (times, oldest first, `interval` ms apart) grouped by `keyOf` (the start
 * of each bar's period). A period ends at the next period's start.
 */
export function profileSpans(
  barTimes: readonly number[],
  interval: number,
  keyOf: (time: number, index: number) => number
): ProfileSpan[] {
  const spans: ProfileSpan[] = [];
  barTimes.forEach((time, index) => {
    const key = keyOf(time, index);
    const last = spans[spans.length - 1];
    if (last !== undefined && last.start === key) {
      last.barTimes.push(time);
      last.end = time + interval;
    } else {
      if (last !== undefined) {
        last.end = Math.min(last.end, key);
      }
      spans.push({ start: key, end: time + interval, barTimes: [time] });
    }
  });
  return spans;
}

/** A span's profile and what it was built from (`spanProfiles` reuses it while unchanged). */
export type SpanProfileEntry = {
  key: string;
  count: number;
  first: ProfileBar | undefined;
  last: ProfileBar | undefined;
  profile: PriceProfile | null;
};

/**
 * Profiles by span start. A live trade changes only the newest lower-timeframe bar, so only
 * the newest span is built again.
 */
export type SpanProfileCache = Map<number, SpanProfileEntry>;

/**
 * The profile of every span from the lower-timeframe `bars` (oldest first) that open inside
 * it; spans without bars get none. With a `cache`, a span whose end, options and bars (the
 * same first and last bar objects and count) did not change keeps its profile.
 */
export function spanProfiles(
  spans: readonly ProfileSpan[],
  bars: readonly ProfileBar[],
  options: PriceProfileOptions,
  developing: boolean,
  interval: number,
  cache?: SpanProfileCache
): PriceProfile[] {
  const optionsKey = `${JSON.stringify(options)}|${developing}|${interval}`;
  const profiles: PriceProfile[] = [];
  let cursor = 0;
  for (const span of spans) {
    const first = span.barTimes[0] ?? span.start;
    while (cursor < bars.length && (bars[cursor]?.timestamp ?? 0) < first) {
      cursor += 1;
    }
    const inside: ProfileBar[] = [];
    let index = cursor;
    while (index < bars.length && (bars[index]?.timestamp ?? 0) < span.end) {
      const bar = bars[index];
      if (bar !== undefined) {
        inside.push(bar);
      }
      index += 1;
    }
    const key = `${optionsKey}|${span.end}|${span.barTimes.length}`;
    const firstBar = inside[0];
    const lastBar = inside[inside.length - 1];
    const cached = cache?.get(span.start);
    const profile =
      cached !== undefined &&
      cached.key === key &&
      cached.count === inside.length &&
      cached.first === firstBar &&
      cached.last === lastBar
        ? cached.profile
        : priceProfile(
            inside,
            span.start,
            span.end,
            options,
            developing ? span.barTimes : [],
            interval
          );
    cache?.set(span.start, {
      key,
      count: inside.length,
      first: firstBar,
      last: lastBar,
      profile,
    });
    if (profile !== null) {
      profiles.push(profile);
    }
  }
  return profiles;
}

/**
 * Time of the first chart bar after `after` whose range includes `price`: a line "Extends
 * ... until it crosses any bar" (TradingView docs); `null` while no bar has.
 */
export function crossingTime(
  bars: readonly { timestamp: number; high: number; low: number }[],
  after: number,
  price: number
): number | null {
  for (const bar of bars) {
    if (bar.timestamp >= after && bar.low <= price && bar.high >= price) {
      return bar.timestamp;
    }
  }
  return null;
}

/** How a profile histogram is drawn. */
export type ProfileHistogramStyle = {
  volume: ProfileVolumeMode;
  /** Longest row in percent of the box width. */
  widthPercent: number;
  /** The rows grow from this edge of the box. */
  placement: "left" | "right";
  values: boolean;
  up: ChartColor;
  down: ChartColor;
  valueAreaUp: ChartColor;
  valueAreaDown: ChartColor;
  pocColor: ChartColor;
  poc: { visible: boolean; width: number };
  /** VAH and VAL lines. */
  vahVal: boolean;
  developingPoc: boolean;
  developingVa: boolean;
};

/** Where the POC, VAH and VAL lines end when extended right (px); `null` = the box edge. */
export type ProfileExtensions = {
  poc: number | null;
  vah: number | null;
  val: number | null;
};

const NO_EXTENSIONS: ProfileExtensions = { poc: null, vah: null, val: null };
const TEXT_MIN_HEIGHT = 10;

function horizontal(
  y: number,
  from: number,
  to: number,
  color: ChartColor,
  width: number,
  dash: number[]
): SeriesPrimitive {
  return {
    kind: "polyline",
    points: [
      { x: from, y },
      { x: to, y },
    ],
    color,
    width,
    dash,
  };
}

function segment(
  x: number,
  length: number,
  top: number,
  height: number,
  color: ChartColor,
  placement: "left" | "right"
): SeriesPrimitive {
  return {
    kind: "rect",
    x: placement === "left" ? x : x - length,
    y: top,
    width: Math.max(0, length),
    height,
    fill: color,
    stroke: null,
  };
}

/** The developing levels as step lines from bar to bar. */
function developingLines(
  profile: PriceProfile,
  frame: IntrabarFrame,
  value: (level: DevelopingLevel) => number,
  color: ChartColor,
  dash: number[]
): SeriesPrimitive | null {
  if (profile.developing.length < 2) {
    return null;
  }
  const points = profile.developing.flatMap((level, index) => {
    const x = frame.timeToX(level.time);
    const y = frame.toY(value(level));
    const previous = profile.developing[index - 1];
    return previous === undefined
      ? [{ x, y }]
      : [
          { x, y: frame.toY(value(previous)) },
          { x, y },
        ];
  });
  return { kind: "polyline", points, color, width: 1, dash };
}

/**
 * The shapes of one profile in the box from `left` to `right` (px): one bar per row from
 * the placement edge, its length by the row's volume against the largest row (Up/Down: the
 * up then the down part; Total: one part; Delta: |up − down| in the colour of its sign), the
 * value-area rows in their colours, the POC (and VAH and VAL) lines across the box or to
 * their extension, the values and the developing lines.
 */
export function profileGeometry(
  profile: PriceProfile,
  left: number,
  right: number,
  frame: IntrabarFrame,
  style: ProfileHistogramStyle,
  textColor: ChartColor,
  extensions: ProfileExtensions = NO_EXTENSIONS
): SeriesPrimitive[] {
  const boxWidth = right - left;
  if (boxWidth <= 0) {
    return [];
  }
  const size = (row: VolumeProfileRow) =>
    style.volume === "delta" ? Math.abs(row.up - row.down) : row.up + row.down;
  const max = Math.max(0, ...profile.rows.map(size));
  const maxLength = (boxWidth * Math.max(0, style.widthPercent)) / 100;
  const edge = style.placement === "left" ? left : right;
  const direction = style.placement === "left" ? 1 : -1;
  const area = profile.valueArea;
  const shapes: SeriesPrimitive[] = [];

  profile.rows.forEach((row, index) => {
    const value = size(row);
    if (max <= 0 || value <= 0) {
      return;
    }
    const top = frame.toY(row.high);
    const height = Math.max(1, frame.toY(row.low) - top - 1);
    const inside = area !== null && index >= area.low && index <= area.high;
    const up = inside ? style.valueAreaUp : style.up;
    const down = inside ? style.valueAreaDown : style.down;
    const length = (maxLength * value) / max;
    switch (style.volume) {
      case "up_down": {
        const total = row.up + row.down;
        const upLength = total > 0 ? (length * row.up) / total : 0;
        shapes.push(segment(edge, upLength, top, height, up, style.placement));
        shapes.push(
          segment(
            edge + direction * upLength,
            length - upLength,
            top,
            height,
            down,
            style.placement
          )
        );
        break;
      }
      case "total":
        shapes.push(segment(edge, length, top, height, up, style.placement));
        break;
      case "delta":
        shapes.push(
          segment(
            edge,
            length,
            top,
            height,
            row.up >= row.down ? up : down,
            style.placement
          )
        );
        break;
    }
    if (style.values && height >= TEXT_MIN_HEIGHT) {
      shapes.push({
        kind: "text",
        x: edge + direction * (length + 14),
        y: top + height / 2 + 5,
        text: formatProfileVolume(
          style.volume === "delta" ? row.up - row.down : row.up + row.down
        ),
        color: textColor,
        baseline: "bottom",
      });
    }
  });

  const rowAt = (index: number | undefined) =>
    index === undefined ? undefined : profile.rows[index];
  const poc = rowAt(profile.poc ?? undefined);
  if (style.poc.visible && poc !== undefined) {
    shapes.push(
      horizontal(
        frame.toY(rowMiddle(poc)),
        left,
        extensions.poc ?? right,
        style.pocColor,
        Math.max(1, style.poc.width),
        []
      )
    );
  }
  const vah = rowAt(area?.high);
  const val = rowAt(area?.low);
  if (style.vahVal && vah !== undefined && val !== undefined) {
    shapes.push(
      horizontal(
        frame.toY(vah.high),
        left,
        extensions.vah ?? right,
        style.valueAreaUp,
        1,
        [4, 3]
      ),
      horizontal(
        frame.toY(val.low),
        left,
        extensions.val ?? right,
        style.valueAreaUp,
        1,
        [4, 3]
      )
    );
  }
  if (style.developingPoc) {
    const line = developingLines(
      profile,
      frame,
      (level) => level.poc,
      style.pocColor,
      []
    );
    if (line !== null) {
      shapes.push(line);
    }
  }
  if (style.developingVa) {
    for (const value of [
      (level: DevelopingLevel) => level.vah,
      (level: DevelopingLevel) => level.val,
    ]) {
      const line = developingLines(
        profile,
        frame,
        value,
        style.valueAreaUp,
        [2, 2]
      );
      if (line !== null) {
        shapes.push(line);
      }
    }
  }
  return shapes;
}

/** The POC, VAH and VAL prices of a profile; `null` when it has none. */
export function profileLevels(
  profile: PriceProfile
): { poc: number; vah: number; val: number } | null {
  const poc = profile.poc === null ? undefined : profile.rows[profile.poc];
  const vah =
    profile.valueArea === null
      ? undefined
      : profile.rows[profile.valueArea.high];
  const val =
    profile.valueArea === null
      ? undefined
      : profile.rows[profile.valueArea.low];
  return poc === undefined || vah === undefined || val === undefined
    ? null
    : { poc: rowMiddle(poc), vah: vah.high, val: val.low };
}

/** The x where each extended line ends: the crossing bar, or the pane's right edge. */
export function profileExtensions(
  profile: PriceProfile,
  bars: readonly { timestamp: number; high: number; low: number }[],
  frame: IntrabarFrame,
  extend: ProfileExtend
): ProfileExtensions {
  const levels = profileLevels(profile);
  if (levels === null) {
    return NO_EXTENSIONS;
  }
  const end = (on: boolean, price: number): number | null => {
    if (!on) {
      return null;
    }
    const time = crossingTime(bars, profile.end, price);
    return time === null ? frame.width : frame.timeToX(time);
  };
  return {
    poc: end(extend.poc, levels.poc),
    vah: end(extend.vah, levels.vah),
    val: end(extend.val, levels.val),
  };
}

/** The Session volume profile type's histogram style from its Symbol-tab fields. */
export function sessionHistogramStyle(
  style: ChartSessionProfileTypeStyle
): ProfileHistogramStyle {
  return {
    volume: style.volume,
    widthPercent: style.widthPercent,
    placement: style.placement,
    values: style.values,
    up: style.up,
    down: style.down,
    valueAreaUp: style.valueAreaUp,
    valueAreaDown: style.valueAreaDown,
    pocColor: style.pocColor,
    poc: style.poc,
    vahVal: style.vahVal,
    developingPoc: style.developingPoc,
    developingVa: style.developingVa,
  };
}

/**
 * The session profiles of the Session volume profile type: one per UTC day of the chart
 * bars, from the lower-timeframe `bars`, with the developing levels when they are on.
 */
export function sessionProfiles(
  barTimes: readonly number[],
  interval: number,
  bars: readonly ProfileBar[],
  style: ChartSessionProfileTypeStyle,
  tickSize: number | null,
  cache?: SpanProfileCache
): PriceProfile[] {
  return spanProfiles(
    profileSpans(barTimes, interval, sessionStart),
    bars,
    {
      layout: profileRowsLayout(style.rowsLayout),
      tickSize,
      valueAreaPercent: style.valueAreaPercent,
    },
    style.developingPoc || style.developingVa,
    interval,
    cache
  );
}

/** Which lines of a span profile extend right until a later bar crosses them. */
export type ProfileExtend = { poc: boolean; vah: boolean; val: boolean };

/**
 * The shapes of span profiles over `frame`: each in the box of its span (from the left edge
 * of its first bar to the left edge of the next span), with the lines of `extend` extended
 * right until a later bar of `bars` (the chart bars) crosses them.
 */
export function spanProfileGeometry(
  frame: IntrabarFrame,
  profiles: readonly PriceProfile[],
  bars: readonly { timestamp: number; high: number; low: number }[],
  histogram: ProfileHistogramStyle,
  extend: ProfileExtend,
  textColor: ChartColor
): SeriesPrimitive[] {
  return profiles.flatMap((profile) => {
    const left = frame.timeToX(profile.start) - frame.halfGapBar;
    const right = frame.timeToX(profile.end) - frame.halfGapBar;
    if (right < 0 || left > frame.width) {
      return [];
    }
    return profileGeometry(
      profile,
      left,
      right,
      frame,
      histogram,
      textColor,
      profileExtensions(profile, bars, frame, extend)
    );
  });
}

/**
 * The shapes of the Session volume profile type over `frame`: each session in the box of
 * its bars, its lines extended right when "Extend POC and VA right" is on.
 */
export function sessionProfileGeometry(
  frame: IntrabarFrame,
  profiles: readonly PriceProfile[],
  bars: readonly { timestamp: number; high: number; low: number }[],
  style: ChartSessionProfileTypeStyle,
  textColor: ChartColor
): SeriesPrimitive[] {
  const extend = style.extendPocVaRight;
  return spanProfileGeometry(
    frame,
    profiles,
    bars,
    sessionHistogramStyle(style),
    { poc: extend, vah: extend, val: extend },
    textColor
  );
}

/**
 * Longest chart timeframe a session profile is built on (TradingView docs: "intraday
 * resolutions and 1D").
 */
export const SESSION_PROFILE_MAX_TIMEFRAME = 86_400;

/**
 * The lower-timeframe bars of the session profiles: the table timeframe over the whole
 * sessions of the visible bars plus one screen on each side; `null` above 1D.
 */
export function sessionIntrabarRequest(
  view: IntrabarView,
  supported: readonly number[]
): IntrabarRequest | null {
  const window = intrabarWindow(view);
  if (window === null || view.timeframe > SESSION_PROFILE_MAX_TIMEFRAME) {
    return null;
  }
  return {
    timeframes: [sessionProfileTimeframe(view.timeframe, supported)],
    from: sessionStart(window.from),
    to: Math.min(view.end, sessionStart(window.to - 1) + DAY_MS),
  };
}
