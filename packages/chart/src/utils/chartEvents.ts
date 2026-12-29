import type {
  ChartLibraryUpdatedDetail,
  ChartSettingsUpdatedDetail,
  DrawingsUpdatedDetail,
  FilledOrderSelectedDetail,
} from "../types/chartEvents";

/** Tells every chart that uses the settings stored under `name` to reload them. */
export function notifyChartSettingsUpdated(name: string): void {
  window.dispatchEvent(
    new CustomEvent<ChartSettingsUpdatedDetail>("klinechart:settings-updated", {
      detail: { name },
    })
  );
}

/** Tells every chart that shows `detail.symbolKey` to reload its drawings. */
export function notifyDrawingsUpdated(detail: DrawingsUpdatedDetail): void {
  window.dispatchEvent(
    new CustomEvent<DrawingsUpdatedDetail>("ltx-chart:drawings-updated", {
      detail,
    })
  );
}

/** Tells every chart to reload the indicator favourites and templates. */
export function notifyIndicatorLibraryUpdated(sourceId: string | null): void {
  window.dispatchEvent(
    new CustomEvent<ChartLibraryUpdatedDetail>(
      "ltx-chart:indicator-library-updated",
      { detail: { sourceId } }
    )
  );
}

/** Tells every chart to reload the settings templates. */
export function notifySettingsTemplatesUpdated(sourceId: string | null): void {
  window.dispatchEvent(
    new CustomEvent<ChartLibraryUpdatedDetail>(
      "ltx-chart:settings-templates-updated",
      { detail: { sourceId } }
    )
  );
}

/** Tells every chart to reload the drawing tool preferences (favourites, tool styles). */
export function notifyDrawingToolPreferencesUpdated(
  sourceId: string | null
): void {
  window.dispatchEvent(
    new CustomEvent<ChartLibraryUpdatedDetail>(
      "ltx-chart:drawing-tool-preferences-updated",
      { detail: { sourceId } }
    )
  );
}

/** Tells the chart of `detail.chartId` to show the details of a clicked fill marker. */
export function notifyFilledOrderSelected(
  detail: FilledOrderSelectedDetail
): void {
  window.dispatchEvent(
    new CustomEvent<FilledOrderSelectedDetail>(
      "ltx-chart:filled-order-selected",
      { detail }
    )
  );
}
