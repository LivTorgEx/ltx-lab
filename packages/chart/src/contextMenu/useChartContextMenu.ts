import { useCallback, useEffect, useRef, useState } from "react";
import type { Chart, Indicator, Nullable } from "klinecharts";
import type { ContextMenuPoint } from "@livtorgex/ui-kit";

import type { HoveredDrawing } from "../drawings/drawingController";
import type { DrawingSession } from "../drawings/drawingSessionContext";
import {
  hitTest,
  readHitGeometry,
  rectContains,
  seriesShapesAt,
  type HitPoint,
} from "./hitTest";
import { createTouchLongPress } from "./touchLongPress";

/** The pane drawing area under the pointer, and the chart's value and time there. */
export type ChartPanePoint = {
  paneId: string;
  /** The value at the pointer on the pane's scale; `null` before the pane has one. */
  price: number | null;
  /** Open time (ms) of the bar at the pointer; `null` before bars load. */
  time: number | null;
};

/** What a right-click opened the menu on. */
export type ChartContextMenuTarget =
  | { kind: "drawing"; drawing: HoveredDrawing }
  | { kind: "series"; indicatorId: string; paneId: string }
  | { kind: "price_axis"; paneId: string }
  | { kind: "time_axis" }
  | ({ kind: "chart" } & ChartPanePoint);

/** An open context menu: where it opened and what it is for. */
export type ChartContextMenuOpen = {
  point: ContextMenuPoint;
  target: ChartContextMenuTarget;
  /**
   * The pane point under the pointer (also under a drawing or a series, whose menu falls back
   * to the chart menu when the chart has none for it); `null` on an axis.
   */
  at: ChartPanePoint | null;
};

type Options = {
  chart: Nullable<Chart>;
  /** The chart's drawing session: the drawing under the pointer and the armed tool. */
  session: DrawingSession | null;
  /** The indicators a right-click on their figures opens the series menu of. */
  seriesMenu: (indicator: Pick<Indicator, "id" | "name">) => boolean;
  /** The menu opened (read what the menu shows of the chart's view then). */
  onOpen?: (opened: ChartContextMenuOpen) => void;
};

type Opened = ChartContextMenuOpen & { chart: Chart };

/** The value and bar time at `point` on the pane of a chart hit. */
function chartPoint(
  chart: Chart,
  paneId: string,
  main: { left: number; top: number },
  point: HitPoint
): { price: number | null; time: number | null } {
  const converted = chart.convertFromPixel(
    [{ x: point.x - main.left, y: point.y - main.top }],
    { paneId }
  );
  const at = Array.isArray(converted) ? converted[0] : converted;
  const price = at?.value;
  const time = at?.timestamp;
  return {
    price: typeof price === "number" && Number.isFinite(price) ? price : null,
    time: typeof time === "number" && Number.isFinite(time) ? time : null,
  };
}

/**
 * The chart's right-click: one `contextmenu` listener on the chart, a hit test of the pointer
 * (`contextMenu/hitTest.ts`: drawing, indicator series, price axis, time axis, chart) and the
 * menu that opens there. The browser's menu never opens on the chart. A right-click that ends
 * an armed drawing tool (it cancels the tool's drawing) opens no menu, and neither does a touch
 * long press (the crosshair shows instead). The one exception is a long press on a transient
 * drawing that takes it (`takesLongPress`: the forecast path) while no tool is armed: the
 * drawing is selected and its menu opens, and the chart's crosshair stays hidden until the
 * next press on the chart.
 */
export function useChartContextMenu({
  chart,
  session,
  seriesMenu,
  onOpen,
}: Options): {
  opened: ChartContextMenuOpen | null;
  close: () => void;
} {
  const [opened, setOpened] = useState<Opened | null>(null);
  const sessionRef = useRef(session);
  const seriesMenuRef = useRef(seriesMenu);
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    sessionRef.current = session;
    seriesMenuRef.current = seriesMenu;
    onOpenRef.current = onOpen;
  }, [session, seriesMenu, onOpen]);

  useEffect(() => {
    if (chart === null) {
      return;
    }
    const dom = chart.getDom();
    if (dom === null) {
      return;
    }
    // Whether the right button went down with a drawing tool armed: that press is the tool's.
    let armedAtPress = false;
    // Whether a long press on a transient drawing hid the crosshair (klinecharts' long tap
    // shows it, and it has no call that clears it): shown again at the next press.
    let crosshairHidden = false;

    const open = (
      point: HitPoint,
      target: ChartContextMenuTarget,
      at: ChartPanePoint | null
    ) => {
      const next = { point, target, at };
      setOpened({ ...next, chart });
      onOpenRef.current?.(next);
    };

    const longPress = createTouchLongPress((point) => {
      const current = sessionRef.current;
      if (current === null || current.armed !== null) {
        return;
      }
      const pane = readHitGeometry(chart).panes.find(({ main }) =>
        rectContains(main, point)
      );
      if (pane === undefined) {
        return;
      }
      const press = {
        paneId: pane.paneId,
        x: point.x - pane.main.left,
        y: point.y - pane.main.top,
      };
      const drawing = current.transients
        .list()
        .find((registration) => registration.takesLongPress?.(press) === true);
      if (drawing === undefined) {
        return;
      }
      current.selectTransient(drawing.id);
      if (chart.getStyles().crosshair.show) {
        chart.setStyles({ crosshair: { show: false } });
        crosshairHidden = true;
      }
      open(
        point,
        { kind: "drawing", drawing: { kind: "transient", id: drawing.id } },
        {
          paneId: pane.paneId,
          ...chartPoint(chart, pane.paneId, pane.main, point),
        }
      );
    });

    const onPointerDown = (event: PointerEvent) => {
      if (crosshairHidden) {
        crosshairHidden = false;
        chart.setStyles({ crosshair: { show: true } });
      }
      if (event.button === 2) {
        armedAtPress = (sessionRef.current?.armed ?? null) !== null;
      }
      longPress.down(event);
    };
    const onPointerMove = (event: PointerEvent) => longPress.move(event);
    const onPointerEnd = () => longPress.end();

    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      const armed = armedAtPress;
      armedAtPress = false;
      if (
        armed ||
        (event instanceof PointerEvent && event.pointerType === "touch")
      ) {
        return;
      }
      const point = { x: event.clientX, y: event.clientY };
      const geometry = readHitGeometry(chart);
      const pane = geometry.panes.find(({ main }) => rectContains(main, point));
      const hit = hitTest(point, {
        drawing: sessionRef.current?.getHovered() ?? null,
        series:
          pane === undefined
            ? []
            : seriesShapesAt(chart, pane, point, seriesMenuRef.current),
        ...geometry,
      });
      if (hit === null) {
        return;
      }
      const at: ChartPanePoint | null =
        pane === undefined
          ? null
          : {
              paneId: pane.paneId,
              ...chartPoint(chart, pane.paneId, pane.main, point),
            };
      const target: ChartContextMenuTarget =
        hit.kind !== "chart"
          ? hit
          : at === null
            ? {
                kind: "chart",
                paneId: hit.pane.paneId,
                price: null,
                time: null,
              }
            : { kind: "chart", ...at };
      open(point, target, at);
    };

    dom.addEventListener("pointerdown", onPointerDown, { capture: true });
    dom.addEventListener("pointermove", onPointerMove, { capture: true });
    dom.addEventListener("pointerup", onPointerEnd, { capture: true });
    dom.addEventListener("pointercancel", onPointerEnd, { capture: true });
    dom.addEventListener("contextmenu", onContextMenu);
    return () => {
      longPress.end();
      dom.removeEventListener("pointerdown", onPointerDown, { capture: true });
      dom.removeEventListener("pointermove", onPointerMove, { capture: true });
      dom.removeEventListener("pointerup", onPointerEnd, { capture: true });
      dom.removeEventListener("pointercancel", onPointerEnd, {
        capture: true,
      });
      dom.removeEventListener("contextmenu", onContextMenu);
    };
  }, [chart]);

  const close = useCallback(() => setOpened(null), []);

  // A menu opened on a chart that has been replaced (another symbol) is closed.
  const current: ChartContextMenuOpen | null =
    opened !== null && opened.chart === chart ? opened : null;
  return { opened: current, close };
}
