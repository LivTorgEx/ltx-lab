import { getSupportedOverlays } from "klinecharts";
import { Toolbar, ToolbarDragHandle } from "@livtorgex/ui-kit";

import { useApplePlatform } from "../components/useChartHotkeys";
import type { DrawingStorageErrorHandler } from "./browserDrawingStorage";
import { DrawingToolButton } from "./DrawingToolButton";
import { useDrawingSession } from "./drawingSessionContext";
import {
  FAVORITES_BAR_LABEL,
  shownFavorites,
  toggleToolbarItem,
  toolbarItemActive,
  toolbarItemKey,
  toolbarItemState,
  toolbarItemTitle,
  type DrawingToolbarContext,
  type DrawingToolbarForecast,
} from "./toolbarGroups";
import { useDrawingToolPreferences } from "./useDrawingToolPreferences";

type Props = {
  /** The Simulation forecast: a starred Forecast shows while it is passed. */
  forecast?: DrawingToolbarForecast;
  /** Failed reads and writes of the tool preferences. */
  onStorageError?: DrawingStorageErrorHandler;
};

/**
 * The favourites bar over the pane: the starred tools in starring order, shown
 * while at least one of them is listed. A button arms its tool (or sets its cursor), and a
 * click on the armed one goes back to the cursor. The bar is dragged by its handle; where it
 * was left is kept in the tool preferences, so every chart shows it there.
 */
export function FavoriteDrawingToolsBar({ forecast, onStorageError }: Props) {
  const session = useDrawingSession();
  const apple = useApplePlatform();
  const { preferences, update, remember } =
    useDrawingToolPreferences(onStorageError);
  if (session === null || !session.drawingsEnabled) {
    return null;
  }
  const supported = getSupportedOverlays();
  const context: DrawingToolbarContext = {
    overlayRegistered: (overlay) => supported.includes(overlay),
    forecast: forecast ?? null,
  };
  const favorites = shownFavorites(preferences, context);
  if (favorites.length === 0) {
    return null;
  }
  const cursor = session.drawingsSettings.cursor;

  return (
    <Toolbar
      ariaLabel={FAVORITES_BAR_LABEL}
      appearance="floating"
      density="compact"
      offset={preferences.favoritesBarPosition}
      onOffsetChange={(offset) => {
        update((stored) => ({ ...stored, favoritesBarPosition: offset }));
      }}
      className="absolute left-2/3 top-2 z-20 -translate-x-1/2"
    >
      <ToolbarDragHandle />
      {favorites.map((item) => {
        const state = toolbarItemState(item, context);
        const title = toolbarItemTitle(item, apple);
        return (
          <DrawingToolButton
            key={toolbarItemKey(item)}
            item={item}
            title={
              state.kind === "disabled" ? `${title}: ${state.reason}` : title
            }
            pressed={toolbarItemActive(item, session.armed, cursor)}
            disabled={state.kind === "disabled"}
            onClick={() => {
              if (toggleToolbarItem(session, item, cursor)) {
                remember(item);
              }
            }}
          />
        );
      })}
    </Toolbar>
  );
}
