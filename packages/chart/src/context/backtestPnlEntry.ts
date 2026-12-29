import { createContext } from "react";

import type { BacktestPnlEntry } from "../indicators/pnlSeries";

/**
 * "Backtest PnL" of the run the chart shows, for the Indicators dialog; `undefined` on a chart
 * without a run. The dialog reads it here, so a run that comes or goes renders the dialog and
 * not the top toolbar around it.
 */
export const BacktestPnlEntryContext = createContext<
  BacktestPnlEntry | undefined
>(undefined);
