import { useSymbol } from "./hooks/api/symbolHooks";
import type { KLineChartFeatures } from "./types/client/features";
import type { ChartScreenshotOutcome } from "./types/client/screenshot";
import { KLineChart } from "./KLineChart";
import { KLineChartBotPositionsContent } from "./position/KLineChartBotPositionsContent";

type Props = {
  botId: number;
  tokenId: number;
  /** Timeframes (seconds) the API provider supports for the token. */
  supportedTimeframes: readonly number[];
  /** Chart tools; an omitted flag keeps `CHART_FEATURES_MINIMAL`. */
  features?: Partial<KLineChartFeatures>;
  /** What a screenshot download or copy did, for the consumer's own notifications. */
  onScreenshot?: (outcome: ChartScreenshotOutcome) => void;
};

export function KLineChartPositionView({
  botId,
  tokenId,
  supportedTimeframes,
  features,
  onScreenshot,
}: Props) {
  const token = useSymbol(tokenId);

  if (token === undefined) {
    console.error(
      `[KLineChartPositionView] symbol not found for tokenId=${tokenId} botId=${botId}`
    );
  }

  return (
    <KLineChart
      token={token}
      chartSettingName="Position"
      supportedTimeframes={supportedTimeframes}
      features={features}
      onScreenshot={onScreenshot}
    >
      {token && <KLineChartBotPositionsContent botId={botId} />}
    </KLineChart>
  );
}
