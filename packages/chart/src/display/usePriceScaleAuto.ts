import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { AxisRange, Chart, Nullable } from "klinecharts";

import {
  CANDLE_PANE_ID,
  paneSequence,
} from "../indicators/indicatorOperations";
import {
  createPriceScaleAuto,
  endShownPricesOnViewMove,
  type PriceScaleAutoState,
} from "./priceScaleRange";

/** The chart's Auto state at one revision: a new object after each change. */
export type PriceScaleAutoView = {
  auto: PriceScaleAutoState;
  revision: number;
};

/**
 * The Auto state of the chart (`useChartDisplay` returns it); `null` outside a provider. The
 * price-axis menu, the corner and the hotkeys read it.
 */
export const PriceScaleAutoContext = createContext<PriceScaleAutoView | null>(
  null
);

/** The chart's Auto state, or `null` outside a `PriceScaleAutoContext` provider. */
export function usePriceScaleAutoView(): PriceScaleAutoView | null {
  return useContext(PriceScaleAutoContext);
}

const NO_SUBSCRIPTION = () => () => {};

type Options = {
  /** Changes with the symbol, the interval and the data loader: Auto turns on then. */
  resetKey: string;
  /** A drag or wheel set an axis range; `true` = the caller fits the axis itself (the lock). */
  onRangeSet?: (paneId: string, range: AxisRange) => boolean;
};

/**
 * Auto (fits data to screen) of the chart's price axes in React state. A press and
 * drag or a wheel on a pane's price axis that changes its range turns that pane's Auto off; a
 * double click on the axis turns it on, as klinecharts fits the data again then. The menu and
 * the corner use `setAuto`. A new `resetKey` turns every pane's Auto on.
 */
export function usePriceScaleAuto(
  chart: Nullable<Chart>,
  { resetKey, onRangeSet }: Options
): PriceScaleAutoView | null {
  const state = useMemo(
    () =>
      chart === null
        ? null
        : createPriceScaleAuto(chart, { pricePaneId: CANDLE_PANE_ID }),
    [chart]
  );
  useEffect(() => {
    state?.setRangeSetHandler(onRangeSet);
  }, [state, onRangeSet]);
  const subscribe = useCallback(
    (listener: () => void) =>
      state === null ? NO_SUBSCRIPTION() : state.subscribe(listener),
    [state]
  );
  const revision = useSyncExternalStore(
    subscribe,
    () => state?.revision() ?? 0,
    () => 0
  );

  useEffect(() => {
    state?.reset();
  }, [state, resetKey]);

  // The prices Bring into view shows end with the next scroll or zoom of the time scale.
  useEffect(
    () =>
      chart === null || state === null
        ? undefined
        : endShownPricesOnViewMove(chart, state),
    [chart, state]
  );

  useEffect(() => {
    if (chart === null || state === null) {
      return;
    }
    const root = chart.getDom();
    if (root === null) {
      return;
    }
    const paneAt = (target: EventTarget | null): string | null => {
      if (!(target instanceof Node)) {
        return null;
      }
      return (
        paneSequence(chart).find(
          (paneId) => chart.getDom(paneId, "yAxis")?.contains(target) ?? false
        ) ?? null
      );
    };
    const rangeKey = (paneId: string): string | null => {
      const range = chart.getYAxes({ paneId })[0]?.getRange();
      return range === undefined ? null : `${range.from}:${range.to}`;
    };

    let pressed: { paneId: string; key: string | null } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) {
        return;
      }
      const paneId = paneAt(event.target);
      pressed = paneId === null ? null : { paneId, key: rangeKey(paneId) };
    };
    const onPointerUp = () => {
      const press = pressed;
      pressed = null;
      if (press !== null && rangeKey(press.paneId) !== press.key) {
        state.rangeSet(press.paneId);
      }
    };
    const onWheel = (event: WheelEvent) => {
      const paneId = paneAt(event.target);
      if (paneId === null) {
        return;
      }
      const key = rangeKey(paneId);
      // klinecharts zooms the axis in its own wheel listener, after this capture listener.
      window.setTimeout(() => {
        if (rangeKey(paneId) !== key) {
          state.rangeSet(paneId);
        }
      }, 0);
    };
    const onDoubleClick = (event: MouseEvent) => {
      const paneId = paneAt(event.target);
      if (paneId !== null) {
        state.doubleClicked(paneId);
      }
    };

    root.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", onPointerUp);
    root.addEventListener("wheel", onWheel, { capture: true, passive: true });
    root.addEventListener("dblclick", onDoubleClick);
    return () => {
      root.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onPointerUp);
      root.removeEventListener("wheel", onWheel, true);
      root.removeEventListener("dblclick", onDoubleClick);
    };
  }, [chart, state]);

  // A new object on every change, so the menu and the corner render again.
  return useMemo(
    () => (state === null ? null : { auto: state, revision }),
    [state, revision]
  );
}

/** How often a price-scale layer reads the chart again while it is shown, ms. */
export const PRICE_SCALE_REFRESH_MS = 1_000;

/**
 * Calls `listener` on the next animation frame (after klinecharts lays the chart out) when
 * `chart`'s view may have changed: a scroll, a zoom, a pane drag, and every
 * `PRICE_SCALE_REFRESH_MS` (new ticks, a drag on an axis). Changes within one frame call it
 * once. Returns the unsubscribe.
 */
export function subscribeChartView(
  chart: Chart,
  listener: () => void
): () => void {
  let frame = 0;
  const schedule = () => {
    if (frame === 0) {
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        listener();
      });
    }
  };
  chart.subscribeAction("onVisibleRangeChange", schedule);
  chart.subscribeAction("onZoom", schedule);
  chart.subscribeAction("onScroll", schedule);
  chart.subscribeAction("onPaneDrag", schedule);
  const timer = window.setInterval(schedule, PRICE_SCALE_REFRESH_MS);
  return () => {
    window.cancelAnimationFrame(frame);
    window.clearInterval(timer);
    chart.unsubscribeAction("onVisibleRangeChange", schedule);
    chart.unsubscribeAction("onZoom", schedule);
    chart.unsubscribeAction("onScroll", schedule);
    chart.unsubscribeAction("onPaneDrag", schedule);
  };
}

/**
 * A number that changes when `chart`'s view may have changed (`subscribeChartView`) while
 * `active`. Layers that read the axis range or the last bars render again with it.
 */
export function useChartViewRevision(
  chart: Nullable<Chart>,
  active: boolean
): number {
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (chart === null || !active) {
      return;
    }
    return subscribeChartView(chart, () => setRevision((value) => value + 1));
  }, [chart, active]);

  return revision;
}
