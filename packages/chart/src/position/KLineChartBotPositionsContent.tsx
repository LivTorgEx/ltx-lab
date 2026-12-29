import { useChartSettings } from "../context/chartSettings";
import { useDisplayItem } from "../display/displayItemsContext";
import { KLineChartFinishedPositions } from "./KLineChartFinishedPositions";
import { KLineChartProgressPositions } from "./KLineChartProgressPositions";
import { tradingParts } from "./tradingLabels";

type Props = {
  botId: number;
};

/**
 * A bot's positions on the chart: the open ones with their orders, and the finished ones under
 * Display "Historical positions".
 */
export function KLineChartBotPositionsContent({ botId }: Props) {
  const settings = useChartSettings();
  const { positionHistory } = tradingParts(settings);

  useDisplayItem("historical_positions");

  return (
    <>
      {positionHistory && <KLineChartFinishedPositions botId={botId} />}
      <KLineChartProgressPositions botId={botId} />
    </>
  );
}
