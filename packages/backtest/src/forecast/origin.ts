/**
 * T0 and P0 of a Simulation, from 1m bars fetched over
 * `[now − 5 min, now + 2 min)` when the mode is entered.
 *
 * The newest returned bar counts as forming and is dropped; T0 is the open
 * time of the newest remaining bar and P0 its close. No client clock is
 * compared, so clock skew never picks a partial bar; a lagging store only
 * makes T0 one bar older.
 */
import type { Candle } from "@ltx-lab/ta";
import type { BacktestForecastSpec } from "../protocol";

/**
 * The forecast origin of the fetched 1m bars (any order); null when fewer
 * than two bars came back (the market data is not ready).
 */
export function forecastOrigin(
  candles: readonly Candle[]
): BacktestForecastSpec["origin"] | null {
  let newest: Candle | null = null;
  let closed: Candle | null = null;
  for (const candle of candles) {
    if (newest === null || candle.timestamp > newest.timestamp) {
      closed = newest;
      newest = candle;
    } else if (candle.timestamp === newest.timestamp) {
      newest = candle;
    } else if (closed === null || candle.timestamp >= closed.timestamp) {
      closed = candle;
    }
  }
  return closed === null
    ? null
    : { time: closed.timestamp, price: closed.close };
}
