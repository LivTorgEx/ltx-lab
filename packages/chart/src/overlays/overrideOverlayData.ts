import type { OverlayCreate } from "klinecharts";

/** What `overrideOverlayData` reads of an update. */
type OverlayDataUpdate = Partial<Pick<OverlayCreate, "id" | "extendData">>;

/** The update that drops an overlay's `extendData`. */
type OverlayDataReset = { id: string; extendData: null };

/** The chart call `overrideOverlayData` makes; a klinecharts `Chart` fits it. */
export type OverlayDataChart<Update extends OverlayDataUpdate> = {
  overrideOverlay(override: Update | OverlayDataReset): boolean;
};

/**
 * Sends an overlay update whose `extendData` replaces the overlay's own. klinecharts merges an
 * update's `extendData` into the overlay's object in place, arrays index by index (klinecharts
 * `OverlayImp.override`): a shorter list keeps its old tail, and a template's cache by object
 * identity reads a stale object. So an update with `extendData` drops the old object first, and
 * the overlay gets a fresh copy of the whole data. The engine paints on the next animation
 * frame, so a template never sees the dropped data. An update without `extendData` is sent as
 * it is.
 *
 * The trading layers keep calling `overrideOverlay`: their templates keep pointer state in the
 * overlay's own object, and their previews send part of the data on purpose.
 */
export function overrideOverlayData<Update extends OverlayDataUpdate>(
  chart: OverlayDataChart<Update>,
  update: Update
): void {
  if (update.id !== undefined && update.extendData !== undefined) {
    chart.overrideOverlay({ id: update.id, extendData: null });
  }
  chart.overrideOverlay(update);
}
