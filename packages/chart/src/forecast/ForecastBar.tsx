import { memo, useMemo } from "react";
import { Trash2 } from "lucide-react";
import {
  Button,
  Icon,
  Toolbar,
  ToolbarSeparator,
  Tooltip,
} from "@livtorgex/ui-kit";

import { useChartControlTarget } from "../agent/useChartControlTarget";
import { useChart } from "../context/chart";
import { readChartTheme } from "../display/chartTheme";
import type { DrawingStorageErrorHandler } from "../drawings/browserDrawingStorage";
import { DrawingFieldControl } from "../drawings/DrawingFieldControl";
import { toolbarItemIcon } from "../drawings/DrawingToolButton";
import { useDrawingSession } from "../drawings/drawingSessionContext";
import {
  applyTransientFields,
  type DrawingFieldKey,
} from "../drawings/settings/fieldTypes";
import { FORECAST_FIELD_TABLES } from "../drawings/settings/forecastFields";
import {
  FORECAST_LABEL,
  forecastDisabledReason,
  toggleToolbarItem,
  toolbarItemActive,
  type DrawingToolbarForecast,
} from "../drawings/toolbarGroups";
import type { ChartDrawingToolbarItem } from "../drawings/types";
import { useDrawingToolPreferences } from "../drawings/useDrawingToolPreferences";
import {
  FORECAST_SWING_SIZE_KEY,
  FORECAST_SWINGS_KEY,
  FORECAST_VOLATILITY_KEY,
  forecastFieldChange,
  forecastFieldValues,
} from "./forecastAnchors";
import type { ChartForecastProps } from "./types";

/** The item the Forecast button arms: the Forecast row of the Forecasting fly-out. */
const FORECAST_ITEM: ChartDrawingToolbarItem = { kind: "forecast" };
/** The forecast bar's Clear button: removes the path, as the path's Remove does. */
const CLEAR_LABEL = "Clear";
/** Why Clear is disabled without a path. */
const CLEAR_NO_PATH = "Draw a forecast first";

type Props = {
  /** The parts of `KLineChart`'s `forecast` it uses: the spec the fields show and edit. */
  forecast: Pick<ChartForecastProps, "spec" | "onChange" | "onClear">;
  /** The Forecast row's state (`forecastToolbarState`): the same disabled reasons. */
  toolbar: DrawingToolbarForecast;
  /** A compact chart: larger touch targets, an icon-only Forecast button. */
  compact?: boolean;
  /** Failed reads and writes of the tool preferences (the Forecasting button's last used item). */
  onStorageError?: DrawingStorageErrorHandler;
};

/**
 * The forecast bar docked under the chart pane while the Simulation is on, in the replay bar's
 * place and style. The Forecast button arms the forecast tool, as the Forecast row of the
 * Forecasting fly-out does, with the row's disabled reasons: it draws a path, or continues the
 * drawn one from its last point. It is pressed while the tool is armed or a path is drawn. Then
 * the forecast's fields (`forecastFields.ts`, the same ones as the path's floating toolbar and
 * Settings → Inputs), which edit the same spec, and Clear, which removes the path (disabled
 * without one). Memoized: a chart render with the same props and drawing session leaves it out.
 * The button, each field and Clear are the chart's controls an assistant points at.
 */
export const ForecastBar = memo(function ForecastBar({
  forecast,
  toolbar,
  compact = false,
  onStorageError,
}: Props) {
  const session = useDrawingSession();
  const chart = useChart();
  const theme = useMemo(() => readChartTheme(chart?.getDom() ?? null), [chart]);
  const { remember } = useDrawingToolPreferences(onStorageError);
  const buttonTarget = useChartControlTarget("forecast.button");
  const volatilityTarget = useChartControlTarget("forecast.volatility");
  const swingsTarget = useChartControlTarget("forecast.swings");
  const swingSizeTarget = useChartControlTarget("forecast.swing_size");
  const clearTarget = useChartControlTarget("forecast.clear");
  if (session === null) {
    return null;
  }

  const size = compact ? "md" : "sm";
  const cursor = session.drawingsSettings.cursor;
  const reason = forecastDisabledReason(toolbar);
  const forecastTitle =
    reason === null ? FORECAST_LABEL : `${FORECAST_LABEL}: ${reason}`;
  const pressed =
    toolbar.pathExists ||
    toolbarItemActive(FORECAST_ITEM, session.armed, cursor);
  const clearTitle = toolbar.pathExists
    ? CLEAR_LABEL
    : `${CLEAR_LABEL}: ${CLEAR_NO_PATH}`;

  /** The control of the field at `key`. */
  const fieldTarget = (key: DrawingFieldKey | undefined) => {
    switch (key) {
      case FORECAST_VOLATILITY_KEY:
        return volatilityTarget;
      case FORECAST_SWINGS_KEY:
        return swingsTarget;
      case FORECAST_SWING_SIZE_KEY:
        return swingSizeTarget;
      default:
        return undefined;
    }
  };

  const values = forecastFieldValues(forecast.spec);
  const transient = {
    fields: values,
    onFieldChange: forecastFieldChange(forecast.spec, forecast.onChange),
  };

  return (
    <Toolbar ariaLabel="Forecast bar" edge="start" density="compact" wrap>
      <Tooltip content={forecastTitle}>
        <span ref={buttonTarget} className="inline-flex">
          <Button
            type="button"
            variant="ghost"
            size={size}
            aria-label={forecastTitle}
            pressed={pressed}
            disabled={reason !== null}
            onClick={() => {
              if (toggleToolbarItem(session, FORECAST_ITEM, cursor)) {
                remember(FORECAST_ITEM);
              }
            }}
          >
            {toolbarItemIcon(FORECAST_ITEM)}
            {compact ? null : FORECAST_LABEL}
          </Button>
        </span>
      </Tooltip>
      <ToolbarSeparator />
      {FORECAST_FIELD_TABLES.forecast.inputs.map((field) => (
        <div
          key={field.path.join(".")}
          ref={fieldTarget(field.path[0])}
          className="flex"
        >
          <DrawingFieldControl
            layout="toolbar"
            field={field}
            values={values}
            onChange={(next) => applyTransientFields(transient, next)}
            theme={theme}
            revision={0}
          />
        </div>
      ))}
      <div className="flex-1" />
      <Tooltip content={clearTitle}>
        <span ref={clearTarget} className="inline-flex">
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label={clearTitle}
            disabled={!toolbar.pathExists}
            onClick={() => forecast.onClear()}
          >
            <Icon icon={Trash2} size="sm" tone="current" />
          </Button>
        </span>
      </Tooltip>
    </Toolbar>
  );
});
