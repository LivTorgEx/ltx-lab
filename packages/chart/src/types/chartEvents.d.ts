// Window events the chart dispatches (utils/chartEvents.ts) and listens to.
// Importing a type from this file brings the typed `WindowEventMap` entries
// into the importing program.

import type { PositionOrder } from "./client/order";

/** The settings stored under `name` changed; charts using them reload. */
export type ChartSettingsUpdatedDetail = {
  name: string;
};

/** The drawings of `symbolKey` changed; `sourceId` is the chart that saved them. */
export type DrawingsUpdatedDetail = {
  symbolKey: string;
  sourceId: string;
};

/**
 * A library shared by every chart changed (indicator favourites and templates, settings
 * templates, drawing tool preferences); every chart but the saving one reloads it.
 * `sourceId` is the chart that saved, or `null` when no chart did.
 */
export type ChartLibraryUpdatedDetail = {
  sourceId: string | null;
};

/** A fill marker was clicked: its chart shows the fill details at the marker. */
export type FilledOrderSelectedDetail = {
  order: PositionOrder;
  /** Id of the klinecharts chart the marker is on (`Chart.id`). */
  chartId: string;
  /** Page coordinates of the click, or `null` when the marker was selected without a pointer. */
  anchor: { pageX: number; pageY: number } | null;
};

/** An alert line was dragged (`overlays/alert.ts`); `KLineChartAlertActions` moves the alert. */
export type AlertDraggedDetail = {
  alertId: string;
  oldPrice: number;
  newPrice: number;
  /** The chart's last price (the last bar's real close) at the drop; `null` without bars. */
  lastPrice: number | null;
};

/** An alert line's delete button was clicked; `KLineChartAlertActions` deletes the alert. */
export type AlertDeleteDetail = {
  alertId: string;
};

declare global {
  interface WindowEventMap {
    "klinechart:settings-updated": CustomEvent<ChartSettingsUpdatedDetail>;
    "ltx-chart:drawings-updated": CustomEvent<DrawingsUpdatedDetail>;
    "ltx-chart:indicator-library-updated": CustomEvent<ChartLibraryUpdatedDetail>;
    "ltx-chart:settings-templates-updated": CustomEvent<ChartLibraryUpdatedDetail>;
    "ltx-chart:drawing-tool-preferences-updated": CustomEvent<ChartLibraryUpdatedDetail>;
    "ltx-chart:filled-order-selected": CustomEvent<FilledOrderSelectedDetail>;
    "ltx-chart:alert-dragged": CustomEvent<AlertDraggedDetail>;
    "ltx-chart:alert-delete": CustomEvent<AlertDeleteDetail>;
  }
}
