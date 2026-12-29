import { useEffect, useLayoutEffect, useState } from "react";
import { ChevronsRight } from "lucide-react";
import { Button, Icon, Tooltip } from "@livtorgex/ui-kit";

import { useChart } from "../context/chart";
import { realBarCount } from "../forecast/forecastData";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { redrawMainSeries } from "../indicators/mainSeries";
import {
  clearOfLegend,
  legendCovers,
  setPaneControlBox,
  subscribeLegendBoxes,
  type PaneBox,
} from "../legend/legendArea";
import { usePaneBounds } from "../legend/usePaneBounds";
import { lastBarOutOfView, scrollToNewestBar } from "./timeScaleActions";

const LABEL = "Scroll to the most recent bar";

/** The button's key among the controls the high and low marks keep clear of. */
const CONTROL_KEY = "scroll_to_real_time";

/** The box of `element` in the pixels of `pane`, the layer over the pane's drawing area. */
function boxInPane(element: HTMLElement, pane: HTMLElement): PaneBox {
  const origin = pane.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  return {
    left: rect.left - origin.left,
    top: rect.top - origin.top,
    right: rect.right - origin.left,
    bottom: rect.bottom - origin.top,
  };
}

/**
 * The button at the bottom right of the price pane that brings the last bar back into view
 * (the last real bar, forecast candles after it). It shows once that bar has left the view
 * (Alt+Shift+Right does the same). Like the navigation buttons (`NavigationButtons`), it never
 * covers the price pane's legend or its pane buttons (`legendCovers`): where its place touches
 * them, as in a collapsed price pane with its pane buttons at the right end of its top line, it
 * has no room and is invisible. It is opaque HTML over the canvas, so the in-pane high and low
 * marks keep their price text clear of it: its box is stored while it shows
 * (`setPaneControlBox`), and the price pane is drawn again when a mark must move for it to
 * show, hide or move.
 */
export function ScrollToRealTimeButton() {
  const chart = useChart();
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const [button, setButton] = useState<HTMLDivElement | null>(null);
  const panes = usePaneBounds(chart, root);
  const [outOfView, setOutOfView] = useState(false);
  // Its place keeps clear of the price pane's legend and pane buttons.
  const [hasRoom, setHasRoom] = useState(true);

  useEffect(() => {
    if (chart === null) {
      return;
    }
    const update = () =>
      setOutOfView(
        lastBarOutOfView(
          chart.getVisibleRange(),
          realBarCount(chart.getDataList())
        )
      );
    update();
    chart.subscribeAction("onVisibleRangeChange", update);
    return () => chart.unsubscribeAction("onVisibleRangeChange", update);
  }, [chart]);

  const pane = panes.find(({ paneId }) => paneId === CANDLE_PANE_ID);
  const width = pane?.width;
  const height = pane?.height;

  // Before the button is first painted, when it hides, when the pane's size moves it, and in
  // the next frame after the price legend's boxes change.
  useLayoutEffect(() => {
    if (chart === null) {
      return;
    }
    if (layer === null || button === null) {
      if (setPaneControlBox(chart, CONTROL_KEY, null)) {
        redrawMainSeries(chart);
      }
      return;
    }
    let frame = 0;
    const place = () => {
      frame = 0;
      const box = boxInPane(button, layer);
      const room = clearOfLegend(box, legendCovers(chart));
      setHasRoom(room);
      if (setPaneControlBox(chart, CONTROL_KEY, room ? box : null)) {
        redrawMainSeries(chart);
      }
    };
    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(place);
      }
    };
    const unsubscribe = subscribeLegendBoxes(chart, schedule);
    place();
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, [chart, layer, button, width, height]);

  // Without the button (it is unmounted, or the chart is gone) the marks take their own places
  // from their next draw on.
  useEffect(() => {
    if (chart === null) {
      return;
    }
    return () => {
      setPaneControlBox(chart, CONTROL_KEY, null);
    };
  }, [chart]);

  return (
    <div ref={setRoot} className="pointer-events-none absolute inset-0">
      {chart !== null && pane !== undefined && outOfView ? (
        // `z-10` as the pane buttons: the library's canvas layers carry `z-index` 1 and 2, so
        // without it they cover the button and take its clicks.
        <div
          ref={setLayer}
          className="pointer-events-none absolute z-10 flex items-end justify-end p-1"
          style={{
            top: pane.top,
            left: pane.left,
            width: pane.width,
            height: pane.height,
          }}
        >
          {/* Invisible, not unmounted, without room: it keeps its box to be placed again. */}
          <div
            ref={setButton}
            className="pointer-events-auto"
            style={hasRoom ? undefined : { visibility: "hidden" }}
          >
            <Tooltip content={LABEL} side="left">
              <Button
                type="button"
                variant="icon"
                size="xs"
                aria-label={LABEL}
                onClick={() => scrollToNewestBar(chart)}
              >
                <Icon icon={ChevronsRight} size="sm" tone="current" />
              </Button>
            </Tooltip>
          </div>
        </div>
      ) : null}
    </div>
  );
}
