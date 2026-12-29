import { useEffect, useState } from "react";

import { useChart } from "../context/chart";
import { realBarCount } from "../forecast/forecastData";
import {
  compareRange,
  sameCompareRange,
  type CompareRange,
} from "./compareSeries";

/**
 * The chart's loaded span and visible base for the compare symbols, read once per animation
 * frame after the visible range changes (scroll, zoom, loaded or realtime bars). It reads the
 * real bars only (forecast candles left out). It changes only when one of its bar times does,
 * so a realtime tick inside a bar changes nothing. `null` until the chart has bars.
 */
export function useCompareRange(): CompareRange | null {
  const chart = useChart();
  const [range, setRange] = useState<CompareRange | null>(null);

  useEffect(() => {
    if (!chart) {
      return;
    }

    let frame: number | null = null;
    const update = () => {
      frame = null;
      const list = chart.getDataList();
      const next = compareRange(
        chart.getVisibleRange(),
        list,
        realBarCount(list)
      );
      setRange((previous) =>
        sameCompareRange(previous, next) ? previous : next
      );
    };
    const schedule = () => {
      if (frame === null) {
        frame = requestAnimationFrame(update);
      }
    };

    chart.subscribeAction("onVisibleRangeChange", schedule);
    schedule();

    return () => {
      chart.unsubscribeAction("onVisibleRangeChange", schedule);
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, [chart]);

  return range;
}
