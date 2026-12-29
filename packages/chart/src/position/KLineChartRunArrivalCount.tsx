import { useEffect, type RefObject } from "react";

import { useChart } from "../context/chart";
import { subscribeChartView } from "../display/usePriceScaleAuto";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import {
  markRunFirstView,
  takeRunArrivalCount,
  type RunArrivalCount,
} from "./overlayPool";

type Props = {
  /** Gets the count for each chart, and `null` once this unmounts. */
  countRef: RefObject<RunArrivalCount | null>;
};

/**
 * Takes the candle pane's overlay count that a run shown from the chart's mount arrives with
 * (`RunArrivalCount`). It mounts with the chart, just before the run's layers, which mount
 * one painted frame later: its first effect with a chart runs where theirs ran when they
 * mounted with the chart, before the chart has its bars. It also marks the chart's first view
 * frame with bars (`markRunFirstView`), where those layers drew their first spans and fills:
 * it follows the view as they did, from the same place.
 */
export function KLineChartRunArrivalCount({ countRef }: Props) {
  const chart = useChart();

  useEffect(() => {
    if (!chart) return;
    countRef.current = takeRunArrivalCount(chart, CANDLE_PANE_ID);
    let stopView: (() => void) | null = subscribeChartView(chart, () => {
      if (chart.getDataList().length === 0) return;
      countRef.current = markRunFirstView(
        countRef.current,
        chart,
        CANDLE_PANE_ID
      );
      stopView?.();
      stopView = null;
    });
    return () => {
      stopView?.();
      countRef.current = null;
    };
  }, [chart, countRef]);

  return null;
}
