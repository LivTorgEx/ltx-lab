import type { Candle } from "../candle";
import { calendarPeriodStart } from "./calendarPeriods";

/** A trading session: "HHMM-HHMM" local time in an IANA time zone. */
export type TradingSession = {
  name: string;
  /** Minutes after local midnight the session opens and closes. */
  start: number;
  end: number;
  timeZone: string;
};

/** TradingView's three default sessions of the Trading sessions built-in. */
export const TRADING_SESSIONS: readonly TradingSession[] = [
  { name: "Tokyo", start: 9 * 60, end: 15 * 60, timeZone: "Asia/Tokyo" },
  {
    name: "London",
    start: 8 * 60 + 30,
    end: 16 * 60 + 30,
    timeZone: "Europe/London",
  },
  {
    name: "New York",
    start: 9 * 60 + 30,
    end: 16 * 60,
    timeZone: "America/New_York",
  },
];

/** One session on the chart: its bars, range, open, close and average close. */
export type TradingSessionBox = {
  /** Index of the session in the list it was computed from. */
  session: number;
  left: number;
  right: number;
  high: number;
  low: number;
  open: number;
  close: number;
  average: number;
};

type TimedOhlc = Pick<Candle, "timestamp" | "open" | "high" | "low" | "close">;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Minutes after local midnight of `time` (ms) in `timeZone`. */
export function minutesInTimeZone(time: number, timeZone: string): number {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
    });
    formatters.set(timeZone, formatter);
  }
  let hour = 0;
  let minute = 0;
  for (const part of formatter.formatToParts(time)) {
    if (part.type === "hour") {
      hour = Number(part.value);
    } else if (part.type === "minute") {
      minute = Number(part.value);
    }
  }
  return hour * 60 + minute;
}

/** `time("", session, timeZone)` is not `na`: the bar opens inside the session. */
export function inTradingSession(
  time: number,
  session: TradingSession
): boolean {
  const minutes = minutesInTimeZone(time, session.timeZone);
  return session.start <= session.end
    ? minutes >= session.start && minutes < session.end
    : minutes >= session.start || minutes < session.end;
}

/**
 * Trading sessions (TradingView built-in, intraday charts): each run of bars
 * inside a session (restarted on a new chart day, UTC) is one box over its
 * high and low with the session's open, its latest close and the average
 * close of its bars.
 */
export function tradingSessionBoxes(
  bars: readonly TimedOhlc[],
  sessions: readonly TradingSession[]
): TradingSessionBox[] {
  const boxes: TradingSessionBox[] = [];
  sessions.forEach((session, sessionIndex) => {
    let active:
      | (TradingSessionBox & { sum: number; count: number })
      | undefined;
    bars.forEach((bar, index) => {
      const previous = bars[index - 1];
      const newDay =
        previous !== undefined &&
        calendarPeriodStart(bar.timestamp, "day") !==
          calendarPeriodStart(previous.timestamp, "day");
      if (!inTradingSession(bar.timestamp, session)) {
        active = undefined;
        return;
      }
      if (active === undefined || newDay) {
        active = {
          session: sessionIndex,
          left: index,
          right: index,
          high: bar.high,
          low: bar.low,
          open: bar.open,
          close: bar.close,
          average: bar.close,
          sum: bar.close,
          count: 1,
        };
        boxes.push(active);
        return;
      }
      active.sum += bar.close;
      active.count += 1;
      active.right = index;
      active.high = Math.max(active.high, bar.high);
      active.low = Math.min(active.low, bar.low);
      active.close = bar.close;
      active.average = active.sum / active.count;
    });
  });
  return boxes.map(
    ({ session, left, right, high, low, open, close, average }) => ({
      session,
      left,
      right,
      high,
      low,
      open,
      close,
      average,
    })
  );
}
