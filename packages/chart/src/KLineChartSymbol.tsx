import { PropsWithChildren } from "react";
import { useSymbol } from "./hooks/api/symbolHooks";
import type { KLineChartFeatures } from "./types/client/features";
import type { ChartScreenshotOutcome } from "./types/client/screenshot";
import { KLineChart } from "./KLineChart";

type Props = PropsWithChildren<{
  symbolId: number;
  /** Timeframes (seconds) the API provider supports for the symbol. */
  supportedTimeframes: readonly number[];
  /** Chart tools; an omitted flag keeps `CHART_FEATURES_MINIMAL`. */
  features?: Partial<KLineChartFeatures>;
  /** What a screenshot download or copy did, for the consumer's own notifications. */
  onScreenshot?: (outcome: ChartScreenshotOutcome) => void;
}>;

export function KLineChartSymbol({
  symbolId,
  supportedTimeframes,
  features,
  onScreenshot,
  children,
}: Props) {
  const token = useSymbol(symbolId);

  if (symbolId !== undefined && token === undefined) {
    console.error(`[KLineChartSymbol] symbol not found for id=${symbolId}`);
  }

  return (
    <KLineChart
      token={token}
      chartSettingName="Symbol"
      supportedTimeframes={supportedTimeframes}
      height={600}
      features={features}
      onScreenshot={onScreenshot}
    >
      {children}
    </KLineChart>
  );
}
