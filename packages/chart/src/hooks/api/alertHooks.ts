import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { useKLineChartDataAdapter } from "../../context/dataAdapterContext";
import type { KLineChartAlertLine } from "../../types/client/dataAdapter";

export const CHART_ALERTS_QUERY_KEY = "Account/Alerts";

const NO_ALERTS: KLineChartAlertLine[] = [];

export function useChartAlerts(symbolKey: string) {
  const adapter = useKLineChartDataAdapter();

  return useQuery({
    queryKey: [CHART_ALERTS_QUERY_KEY, { symbolKey, source: "chart" }],
    // Not run without `loadAlerts` (`enabled`); the empty list only satisfies the type.
    queryFn: () =>
      adapter.loadAlerts
        ? adapter.loadAlerts({ symbolKey })
        : Promise.resolve(NO_ALERTS),
    enabled: Boolean(adapter.loadAlerts) && Boolean(symbolKey),
    placeholderData: keepPreviousData,
  });
}
