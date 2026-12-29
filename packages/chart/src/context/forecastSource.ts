import { createContext } from "react";

import type { ForecastSource } from "../forecast/forecastCandles";

/**
 * The Simulation's forecast candles for the chart's live data loader (`useForecastSource`);
 * `null` while the chart shows none. The loader reads them here, so new forecast candles (a
 * 1m result's bars after T0) render the loader and not the top toolbar around it.
 */
export const ForecastSourceContext = createContext<ForecastSource | null>(null);
