import { useSymbolKeyFromAll } from "./hooks/api/symbolHooks";
import { BotSchema } from "./types/client/bot";
import type { KLineChartFeatures } from "./types/client/features";
import type { ChartScreenshotOutcome } from "./types/client/screenshot";
import { KLineChart } from "./KLineChart";
import { KLineChartBotPositionsContent } from "./position/KLineChartBotPositionsContent";

type Props = {
  bot: BotSchema;
  /** Timeframes (seconds) the API provider supports for the bot's symbol. */
  supportedTimeframes: readonly number[];
  /** Chart tools; an omitted flag keeps `CHART_FEATURES_MINIMAL`. */
  features?: Partial<KLineChartFeatures>;
  /** What a screenshot download or copy did, for the consumer's own notifications. */
  onScreenshot?: (outcome: ChartScreenshotOutcome) => void;
};

export function KLineChartBot({
  bot,
  supportedTimeframes,
  features,
  onScreenshot,
}: Props) {
  const token = useSymbolKeyFromAll(bot.symbol_key);

  if (token === undefined) {
    console.error(
      `[KLineChartBot] symbol not found for bot.symbol_key=${bot.symbol_key}`
    );
  }

  return (
    <KLineChart
      token={token}
      chartSettingName="Bot"
      supportedTimeframes={supportedTimeframes}
      height={600}
      features={features}
      onScreenshot={onScreenshot}
    >
      {token && <KLineChartBotPositionsContent botId={bot.id} />}
    </KLineChart>
  );
}
