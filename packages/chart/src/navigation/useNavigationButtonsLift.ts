import { useLayoutEffect, useState } from "react";
import type { Chart, Nullable } from "klinecharts";

import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { legendCovers, subscribeLegendBoxes } from "../legend/legendArea";
import type { PaneBounds } from "../legend/usePaneBounds";
import {
  navigationButtonsLift,
  subscribeTradingRows,
  tradingRows,
} from "./navigationArea";

/**
 * How far the navigation buttons `buttons` (their box, while it is mounted) move up from their
 * place at the bottom centre of the price `pane` to keep clear of the trading lines drawn
 * there and of the pane's legend and pane buttons (`legendCovers`) (`navigationButtonsLift`);
 * `null` when there is no room for them. Placed before the buttons are first painted, and again
 * in the next frame after a line's row or the legend's boxes change.
 */
export function useNavigationButtonsLift(
  chart: Nullable<Chart>,
  pane: PaneBounds | undefined,
  buttons: HTMLElement | null
): number | null {
  const [lift, setLift] = useState<number | null>(0);
  const width = pane?.width;
  const height = pane?.height;

  useLayoutEffect(() => {
    if (
      chart === null ||
      buttons === null ||
      width === undefined ||
      height === undefined
    ) {
      return;
    }
    let frame = 0;
    const place = () => {
      frame = 0;
      setLift(
        navigationButtonsLift(
          { width, height },
          { width: buttons.offsetWidth, height: buttons.offsetHeight },
          [...tradingRows(chart, CANDLE_PANE_ID), ...legendCovers(chart)]
        )
      );
    };
    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(place);
      }
    };
    const unsubscribeRows = subscribeTradingRows(chart, schedule);
    const unsubscribeLegend = subscribeLegendBoxes(chart, schedule);
    place();
    return () => {
      cancelAnimationFrame(frame);
      unsubscribeRows();
      unsubscribeLegend();
    };
  }, [chart, buttons, width, height]);

  return lift;
}
