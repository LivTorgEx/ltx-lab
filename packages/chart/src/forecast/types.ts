import type { KLineChartBar } from "../types/client/dataAdapter";

/** T0 and P0: the open time (ms) and the close of the newest closed 1m bar. */
export type ForecastOrigin = { time: number; price: number };

/** A point of the drawn path: the 1m bar opening at `time` (ms) closes at `price`. */
export type ForecastAnchor = { time: number; price: number };

/** The noise of the synthetic bars, in ATRs of the 1m history (Volatility 0× to 16×). */
export type ForecastVolatilityScale = 0 | 2 | 4 | 8 | 16;

/**
 * How far waves 2 and 4 of a swing group go back, in percent of the wave right before them
 * (Swing size 5 % to 75 %).
 */
export type ForecastSwingSize = 5 | 10 | 25 | 50 | 75;

/**
 * The drawn forecast: its path (`[]` = no path), the volatility and the swings between two
 * points.
 */
export type ChartForecastSpec = {
  anchors: readonly ForecastAnchor[];
  volatilityScale: ForecastVolatilityScale;
  /**
   * The 5-wave groups between two points (waves 1, 3 and 5 with the line, 2 and 4 back): a
   * whole number from 0, with no upper limit; 0 is off.
   */
  swings: number;
  swingSize: ForecastSwingSize;
};

/**
 * The Simulation's forecast tool on a chart (`KLineChart`'s `forecast`). While it is passed,
 * the Forecasting fly-out lists the Forecast row, the forecast bar docks under the chart pane,
 * the chart draws the path and the start mark at T0, and the Replay toggle is hidden. With a
 * drawn path the chart puts `bars` into its data as candles of its own period, so it scrolls,
 * zooms and shows the crosshair over them like over real candles; the real bars after T0 come
 * back once the path is cleared or the forecast is no longer passed.
 */
export type ChartForecastProps = {
  origin: ForecastOrigin;
  spec: ChartForecastSpec;
  /**
   * The synthetic 1m bars after T0 the chart shows as its forecast candles: those of the
   * current result of a run on 1m candles, else the consumer's 1m preview bars of the drawn path
   * (before a run, and after a run on longer candles, whose own candles are built from these
   * bars); `[]` for none.
   */
  bars: readonly KLineChartBar[];
  /**
   * The path, volatility or swings changed (a drawn or continued path, a moved, added or
   * removed point, the fields of the path or of the forecast bar).
   */
  onChange: (spec: ChartForecastSpec) => void;
  /** The path was removed (Remove, Delete, Backspace, wheel click, the forecast bar's Clear). */
  onClear: () => void;
  /**
   * The forecast tool was armed (`true`: a path, or a continuation of the drawn one, is being
   * drawn) or is no longer armed (`false`: a double-click finished it, Esc, a right-click or
   * another tool cancelled it, or it can no longer be used: the forecast was removed, the chart
   * type is price-based, the chart unmounted). Called on a change only, and `false` only to the
   * callback that got `true`; a new callback while armed gets `false` on the old one, then
   * `true`, so pass a stable one (a state setter or a `useCallback`). A double-click calls
   * `onChange` with the path first, then this with `false`, so a spec with anchors while the
   * tool is not armed is a path nobody is drawing.
   */
  onArmedChange?: (armed: boolean) => void;
  /**
   * The intervals (seconds) the Simulation can show; the interval menu disables the others
   * with "Not available in Simulation".
   */
  isTimeframeAllowed: (seconds: number) => boolean;
};
