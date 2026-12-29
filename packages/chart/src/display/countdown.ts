const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * The shortest interval counted in months (seconds). A month has no fixed length, so the
 * countdown is hidden from here on, as TradingView hides it on 1M (TradingView docs).
 */
export const COUNTDOWN_MONTH_SECONDS = 28 * 86_400;

/** How often the countdown text is drawn again (`extendTexts[].updateInterval`), ms. */
export const COUNTDOWN_UPDATE_MS = 1_000;

/** Whether an interval of `timeframeSeconds` shows the countdown: not on month intervals. */
export function countdownShown(timeframeSeconds: number): boolean {
  return timeframeSeconds > 0 && timeframeSeconds < COUNTDOWN_MONTH_SECONDS;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Close time (ms) of the bar of `sizeMs` that holds `nowMs`, on the grid of the newest bar
 * (open time `barOpenMs`): the bar a trade at `nowMs` opens in the realtime merge
 * (`helpers/realtimeCandle.ts`, `barOpenTime`). The newest bar's own close until it has closed.
 */
function currentBarClose(
  barOpenMs: number,
  sizeMs: number,
  nowMs: number
): number {
  const elapsedBars = Math.max(0, Math.floor((nowMs - barOpenMs) / sizeMs));
  return barOpenMs + (elapsedBars + 1) * sizeMs;
}

/**
 * The time left until the bar closes, as TradingView writes it under the last price (format
 * unverified): "mm:ss" under an hour, "hh:mm:ss" under a day, "{d}d {hh}h" from a day on. The bar
 * is the newest one (open time `barOpenMs`). On a live chart (`live`: the realtime feed is on
 * and no bar replay runs) the market trades 24/7, so once that bar has closed it counts down
 * the bar now forming, on the newest bar's grid: a quiet market has no new bar until its first
 * trade. Empty (no countdown) on month intervals, and without a live feed once the newest bar
 * has closed (history, a bar replay).
 */
export function countdownText(
  barOpenMs: number,
  timeframeSeconds: number,
  nowMs: number,
  live: boolean
): string {
  if (!countdownShown(timeframeSeconds)) {
    return "";
  }
  const sizeMs = timeframeSeconds * 1000;
  const closeMs = live
    ? currentBarClose(barOpenMs, sizeMs, nowMs)
    : barOpenMs + sizeMs;
  const left = Math.ceil((closeMs - nowMs) / 1000);
  if (!(left > 0)) {
    return "";
  }
  const leftMs = left * 1000;
  const days = Math.floor(leftMs / DAY_MS);
  const hours = Math.floor((leftMs % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((leftMs % HOUR_MS) / MINUTE_MS);
  const seconds = Math.floor((leftMs % MINUTE_MS) / 1000);
  if (days > 0) {
    return `${days}d ${twoDigits(hours)}h`;
  }
  if (hours > 0) {
    return `${twoDigits(hours)}:${twoDigits(minutes)}:${twoDigits(seconds)}`;
  }
  return `${twoDigits(minutes)}:${twoDigits(seconds)}`;
}

/**
 * Why the countdown is not shown on price-based chart types (their bars have no close time;
 * unverified).
 */
export const COUNTDOWN_PRICE_BASED_REASON =
  "Not shown on price-based chart types";

/** Why the countdown is not shown on month intervals (TradingView docs). */
export const COUNTDOWN_MONTH_REASON = "Not shown on monthly intervals";

/** Why the countdown cannot be shown on a chart, or `null` when it can. */
export function countdownUnavailableReason(
  timeframeSeconds: number,
  timeBased: boolean
): string | null {
  if (!timeBased) {
    return COUNTDOWN_PRICE_BASED_REASON;
  }
  return countdownShown(timeframeSeconds) ? null : COUNTDOWN_MONTH_REASON;
}
