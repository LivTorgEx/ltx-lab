import { useCallback, useContext, useEffect, useMemo, useRef } from "react";
import type { Chart } from "klinecharts";

import {
  readHitGeometry,
  rectContains,
  seriesAt,
  seriesShapesAt,
} from "../contextMenu/hitTest";
import { useChartSettings } from "../context/chartSettings";
import { PnlSeriesSettingsContext } from "../context/pnlSeriesSettings";
import { useDrawingSession } from "../drawings/drawingSessionContext";
import { useIndicatorOperations } from "../indicators/indicatorOperations";
import { indicatorStyleOf } from "../indicators/indicatorSettings";
import { usePaneMaximize } from "../navigation/usePaneMaximize";

type Props = {
  chart: Chart | null;
  chartSettingName: string;
  /** Opens an indicator's Settings dialog (a double-click on its series). */
  onIndicatorSettings: (indicatorId: string) => void;
};

/** No pane state is set before the chart exists. */
function noPaneState() {}

/**
 * The double-click on the chart's panes; it draws nothing. A double-click on an indicator's
 * series opens its Settings dialog, as the legend's Settings does: a stored indicator or a PnL
 * line with settings, not while Lock indicators is on. A drawing under the pointer keeps the
 * double-click, and so does a drawing tool armed at either of its presses (a Path or Polyline
 * ends on a double-click, and the chart reports that before the browser's double-click event).
 * Off such a series and such a drawing the double-click maximizes the pane, through the chart's
 * indicator operations on the undo history it renders in. It reads the drawing session and the
 * PnL series settings itself, so their changes render it and not the top toolbar around it.
 */
export function KLineChartPaneDoubleClick({
  chart,
  chartSettingName,
  onIndicatorSettings,
}: Props) {
  const settings = useChartSettings();
  // A stored indicator is drawn with its Style tab values (`IndicatorSettingsDialog`).
  const styleOf = useMemo(
    () => (chart === null ? undefined : indicatorStyleOf(chart)),
    [chart]
  );
  const operations = useIndicatorOperations(
    chartSettingName,
    styleOf === undefined ? {} : { styleOf }
  );

  const drawingSession = useDrawingSession();
  const seriesSettings = useContext(PnlSeriesSettingsContext);
  const indicatorsLocked = settings.drawings.lockIndicators;
  const storedIndicators = settings.indicators;
  const armedPresses = useRef<readonly [boolean, boolean]>([false, false]);
  useEffect(() => {
    const root = chart?.getDom() ?? null;
    if (root === null) {
      return;
    }
    const onPointerDown = () => {
      armedPresses.current = [
        armedPresses.current[1],
        (drawingSession?.armed ?? null) !== null,
      ];
    };
    root.addEventListener("pointerdown", onPointerDown, { capture: true });
    return () =>
      root.removeEventListener("pointerdown", onPointerDown, {
        capture: true,
      });
  }, [chart, drawingSession]);
  const drawingKeepsDoubleClick = useCallback((): boolean => {
    const [firstPressArmed, secondPressArmed] = armedPresses.current;
    return (
      firstPressArmed ||
      secondPressArmed ||
      (drawingSession?.armed ?? null) !== null ||
      (drawingSession?.getHovered() ?? null) !== null
    );
  }, [drawingSession]);
  const settingsSeriesAt = useCallback(
    (event: MouseEvent): string | null => {
      if (chart === null || indicatorsLocked || drawingKeepsDoubleClick()) {
        return null;
      }
      const point = { x: event.clientX, y: event.clientY };
      const pane = readHitGeometry(chart).panes.find(({ main }) =>
        rectContains(main, point)
      );
      if (pane === undefined) {
        return null;
      }
      const stored = new Set(storedIndicators.map(({ id }) => id));
      const series = seriesShapesAt(
        chart,
        pane,
        point,
        ({ id }) => stored.has(id) || seriesSettings.has(id)
      );
      return seriesAt(point, series)?.indicatorId ?? null;
    },
    [
      chart,
      indicatorsLocked,
      drawingKeepsDoubleClick,
      storedIndicators,
      seriesSettings,
    ]
  );
  useEffect(() => {
    const root = chart?.getDom() ?? null;
    if (root === null) {
      return;
    }
    const onDoubleClick = (event: MouseEvent) => {
      const indicatorId = settingsSeriesAt(event);
      if (indicatorId !== null) {
        onIndicatorSettings(indicatorId);
      }
    };
    root.addEventListener("dblclick", onDoubleClick);
    return () => root.removeEventListener("dblclick", onDoubleClick);
  }, [chart, settingsSeriesAt, onIndicatorSettings]);
  // The pane double-click maximizes the pane only off such a series and off a drawing that
  // keeps the double-click (the one that finishes a Path, a Polyline or the forecast path).
  const objectHit = useCallback(
    (event: MouseEvent) =>
      drawingKeepsDoubleClick() || settingsSeriesAt(event) !== null,
    [drawingKeepsDoubleClick, settingsSeriesAt]
  );
  usePaneMaximize({
    chart,
    enabled: true,
    setPaneState: operations?.setPaneState ?? noPaneState,
    isObjectHit: objectHit,
  });
  return null;
}
