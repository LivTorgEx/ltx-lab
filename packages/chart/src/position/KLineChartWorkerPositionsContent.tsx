import { useMemo } from "react";
import { useAccountStrategyNFTWorkerBots } from "../hooks/api/account/strategyNFTWorkerHooks";
import { useChartSettings } from "../context/chartSettings";
import { useDisplayItem } from "../display/displayItemsContext";
import { KLineChartWorkerPositionsWrapper } from "./KLineChartWorkerPositionsWrapper";
import { KLineChartFinishedPositions } from "./KLineChartFinishedPositions";
import { tradingParts } from "./tradingLabels";

interface KLineChartWorkerPositionsContentProps {
  workerIdsArray: number[];
  symbolId: number;
  tokenName: string;
  showPositions: boolean;
}

/**
 * Reusable component for displaying finished and active positions on a chart.
 * Handles fetching completed positions and rendering them alongside active positions. The
 * finished positions follow Display "Historical positions".
 */
export function KLineChartWorkerPositionsContent({
  workerIdsArray,
  symbolId,
  tokenName,
  showPositions,
}: KLineChartWorkerPositionsContentProps) {
  const settings = useChartSettings();
  const showFinished = showPositions && tradingParts(settings).positionHistory;

  useDisplayItem("historical_positions");
  // Fetch all bots for the worker filtered by symbol
  const { data: workerBots = [] } = useAccountStrategyNFTWorkerBots(
    showFinished && workerIdsArray.length === 1 ? workerIdsArray[0] : undefined,
    symbolId
  );

  // Get bot IDs for this symbol that have finished status
  const botIds = useMemo(() => {
    return workerBots.map((bot: { id: number }) => bot.id);
  }, [workerBots]);

  return (
    <>
      {botIds.map((botId) => (
        <KLineChartFinishedPositions key={`finished-${botId}`} botId={botId} />
      ))}
      {showPositions && workerIdsArray.length === 1 && (
        <KLineChartWorkerPositionsWrapper
          workerIds={workerIdsArray}
          tokenName={tokenName}
        />
      )}
    </>
  );
}
