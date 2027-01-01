import { memo, useState, type ReactNode, type RefCallback } from "react";
import { getSupportedOverlays } from "klinecharts";
import { ZoomOut } from "lucide-react";
import {
  Button,
  Icon,
  KeepDrawingIcon,
  Toolbar,
  ToolbarSeparator,
  type ActionMenuEntry,
  type EmojiPickerTab,
} from "@livtorgex/ui-kit";

import { useChartControlTarget } from "../agent/useChartControlTarget";
import { useApplePlatform } from "../components/useChartHotkeys";
// Registers the Zoom in tool's range overlays (`ZOOM_PRESS_OVERLAY_NAME`, `ZOOM_OVERLAY_NAME`).
import "../overlays/zoomSelection";
import type { ChartDrawingCursor } from "../types/client/chart";
import type { DrawingStorageErrorHandler } from "./browserDrawingStorage";
import type { DrawingArm } from "./drawingController";
import {
  DrawingGroupButton,
  type DrawingGroupFlyout,
} from "./DrawingGroupButton";
import { DrawingHideMenu } from "./DrawingHideMenu";
import { DrawingIconsPanel } from "./DrawingIconsPanel";
import { DrawingLockMenu } from "./DrawingLockMenu";
import { DrawingRemoveMenu } from "./DrawingRemoveMenu";
import { useDrawingSession } from "./drawingSessionContext";
import { DrawingSyncMenu } from "./DrawingSyncMenu";
import { DrawingToolButton, toolbarItemIcon } from "./DrawingToolButton";
import { MagnetMenu } from "./MagnetMenu";
import {
  isFavoriteToolbarItem,
  type DrawingToolPreferences,
} from "./toolPreferences";
import {
  DRAWING_TOOL_GROUP_LABELS,
  KEEP_DRAWING_LABEL,
  VALUES_TOOLTIP_LABEL,
  ZOOM_OUT_LABEL,
  availableGlyphTools,
  drawingFlyoutRows,
  drawingToolbarSlots,
  shownGroupItem,
  chooseToolbarItem,
  toggleToolbarItem,
  toolbarItemActive,
  toolbarItemLabel,
  toolbarItemShortcut,
  toolbarItemState,
  toolbarItemTitle,
  withFavorite,
  type DrawingFlyoutRow,
  type DrawingToolbarForecast,
  type DrawingToolbarSlot,
  type DrawingToolbarSlotsContext,
} from "./toolbarGroups";
import type {
  ChartDrawingToolbarItem,
  DrawingToolGroup,
  GlyphTool,
} from "./types";
import { useDrawingToolPreferences } from "./useDrawingToolPreferences";

type Props = {
  /**
   * The Simulation forecast (`KLineChart`'s `forecast`): the Forecasting fly-out lists the
   * Forecast row while it is passed.
   */
  forecast?: DrawingToolbarForecast;
  /** Failed reads and writes of the tool preferences (favourites, last used tools). */
  onStorageError?: DrawingStorageErrorHandler;
};

/** What the fly-out rows show and do. */
export type FlyoutActions = {
  armed: DrawingArm | null;
  cursor: ChartDrawingCursor;
  apple: boolean;
  preferences: DrawingToolPreferences;
  valuesTooltipOnLongPress: boolean;
  onChoose: (item: ChartDrawingToolbarItem) => void;
  onFavorite: (item: ChartDrawingToolbarItem, active: boolean) => void;
  onValuesTooltip: (on: boolean) => void;
};

/**
 * The menu entries of a fly-out: CAPS headings, separators, a row per cursor or tool with its
 * icon, keys and favourite star (checked while in effect; a disabled row shows why), and the
 * Cursors toggle. The fly-outs and Quick search show them.
 */
export function flyoutEntries(
  rows: readonly DrawingFlyoutRow[],
  actions: FlyoutActions
): ActionMenuEntry[] {
  return rows.map((row): ActionMenuEntry => {
    switch (row.kind) {
      case "heading":
        return { kind: "label", id: row.id, label: row.label };
      case "separator":
        return { kind: "separator", id: row.id };
      case "values_tooltip":
        return {
          kind: "toggle",
          id: row.id,
          label: VALUES_TOOLTIP_LABEL,
          checked: actions.valuesTooltipOnLongPress,
          keepOpen: true,
          onCheckedChange: actions.onValuesTooltip,
        };
      case "item": {
        const { item, disabledReason } = row;
        const label = toolbarItemLabel(item);
        const shortcut = toolbarItemShortcut(item, actions.apple);
        return {
          kind: "radio",
          id: row.id,
          label,
          icon: toolbarItemIcon(item),
          checked: toolbarItemActive(item, actions.armed, actions.cursor),
          disabled: disabledReason !== null,
          ...(disabledReason === null ? {} : { description: disabledReason }),
          ...(shortcut === null ? {} : { shortcut }),
          favorite: {
            active: isFavoriteToolbarItem(actions.preferences, item),
            onToggle: (active) => actions.onFavorite(item, active),
            label: `Favorite ${label}`,
          },
          onSelect: () => actions.onChoose(item),
        };
      }
    }
  });
}

/**
 * The left drawing toolbar in TradingView's order: the tool groups (Cursors,
 * Trend tools, Gann and Fibonacci tools, Patterns, Forecasting and measurement tools,
 * Geometric shapes, Annotation tools, Icons), Measure and Zoom in, then Magnets, Keep
 * drawing, Lock options, Hide options, Sync drawings (multi-chart layouts only) and Remove
 * objects. A group shows while one of its tools is drawn (its overlay is registered). A group
 * button arms its last used item, and its chevron opens the fly-out with the favourite stars.
 * The toolbar is as tall as its parent; when the tools do not fit, they scroll, with an arrow
 * at each end. Memoized: a chart render with the same props and drawing session leaves it out.
 * The group buttons are the chart's controls an assistant points at.
 */
export const DrawingToolbar = memo(function DrawingToolbar({
  forecast,
  onStorageError,
}: Props) {
  const session = useDrawingSession();
  const apple = useApplePlatform();
  const { preferences, update, remember } =
    useDrawingToolPreferences(onStorageError);
  const [iconsOpen, setIconsOpen] = useState(false);
  const [iconsTab, setIconsTab] = useState<EmojiPickerTab>("emojis");
  const groupTargets: Readonly<
    Record<DrawingToolGroup, RefCallback<HTMLElement>>
  > = {
    cursors: useChartControlTarget("toolbar.cursors"),
    trend: useChartControlTarget("toolbar.trend"),
    gann_fibonacci: useChartControlTarget("toolbar.gann_fibonacci"),
    patterns: useChartControlTarget("toolbar.patterns"),
    forecasting: useChartControlTarget("toolbar.forecasting"),
    shapes: useChartControlTarget("toolbar.shapes"),
    annotations: useChartControlTarget("toolbar.annotations"),
    icons: useChartControlTarget("toolbar.icons"),
  };
  if (session === null || !session.drawingsEnabled) {
    return null;
  }
  const supported = getSupportedOverlays();
  const context: DrawingToolbarSlotsContext = {
    overlayRegistered: (overlay) => supported.includes(overlay),
    forecast: forecast ?? null,
    syncAvailable: session.syncAvailable,
  };
  const { armed } = session;
  const drawings = session.drawingsSettings;
  const cursor = drawings.cursor;

  const choose = (item: ChartDrawingToolbarItem) => {
    chooseToolbarItem(session, item);
    remember(item);
  };
  const toggle = (item: ChartDrawingToolbarItem) => {
    if (toggleToolbarItem(session, item, cursor)) {
      remember(item);
    }
  };
  const actions: FlyoutActions = {
    armed,
    cursor,
    apple,
    preferences,
    valuesTooltipOnLongPress: drawings.valuesTooltipOnLongPress,
    onChoose: choose,
    onFavorite: (item, active) => {
      update((stored) => withFavorite(stored, item, active));
    },
    onValuesTooltip: session.setValuesTooltipOnLongPress,
  };
  const pickGlyph = (tool: GlyphTool, glyph: string) => {
    setIconsOpen(false);
    choose({ kind: "glyph", tool, glyph });
  };

  const slot = (entry: DrawingToolbarSlot): ReactNode => {
    switch (entry.kind) {
      case "group": {
        const { group } = entry;
        const shown = shownGroupItem(group, context, {
          armed,
          cursor,
          preferences,
        });
        if (shown === null) {
          return null;
        }
        const state = toolbarItemState(shown, context);
        const title = toolbarItemTitle(shown, apple);
        const flyout: DrawingGroupFlyout =
          group === "icons"
            ? {
                kind: "panel",
                open: iconsOpen,
                onOpenChange: setIconsOpen,
                content: (
                  <DrawingIconsPanel
                    tools={availableGlyphTools(context)}
                    defaultTab={iconsTab}
                    onTabChange={setIconsTab}
                    onPick={pickGlyph}
                  />
                ),
              }
            : {
                kind: "menu",
                items: flyoutEntries(
                  drawingFlyoutRows(group, context),
                  actions
                ),
              };
        return (
          <div key={group} ref={groupTargets[group]}>
            <DrawingGroupButton
              label={DRAWING_TOOL_GROUP_LABELS[group]}
              icon={toolbarItemIcon(shown)}
              title={
                state.kind === "disabled" ? `${title}: ${state.reason}` : title
              }
              pressed={toolbarItemActive(shown, armed, cursor)}
              disabled={state.kind === "disabled"}
              onClick={() => toggle(shown)}
              flyout={flyout}
            />
          </div>
        );
      }
      case "separator":
        return <ToolbarSeparator key={entry.id} />;
      case "measure":
        return (
          <DrawingToolButton
            key="measure"
            item={{ kind: "measure" }}
            title={toolbarItemTitle({ kind: "measure" }, apple)}
            pressed={armed?.kind === "measure"}
            onClick={() => toggle({ kind: "measure" })}
          />
        );
      case "zoom":
        // While the tool's zoom is in effect the button reads "Zoom out" and restores the
        // view before it (unverified).
        return session.zoomed && armed?.kind !== "zoom" ? (
          <Button
            key="zoom"
            type="button"
            variant="icon-ghost"
            size="sm"
            aria-label={ZOOM_OUT_LABEL}
            title={ZOOM_OUT_LABEL}
            onClick={() => session.zoomOut()}
          >
            <Icon icon={ZoomOut} size="sm" tone="current" />
          </Button>
        ) : (
          <DrawingToolButton
            key="zoom"
            item={{ kind: "zoom" }}
            title={toolbarItemTitle({ kind: "zoom" }, apple)}
            pressed={armed?.kind === "zoom"}
            onClick={() => toggle({ kind: "zoom" })}
          />
        );
      case "magnets":
        return <MagnetMenu key="magnets" />;
      case "keep_drawing":
        return (
          <Button
            key="keep_drawing"
            type="button"
            variant="icon-ghost"
            size="sm"
            aria-label={KEEP_DRAWING_LABEL}
            title={KEEP_DRAWING_LABEL}
            pressed={drawings.keepDrawing}
            onClick={() => session.setKeepDrawing(!drawings.keepDrawing)}
          >
            <Icon icon={KeepDrawingIcon} size="sm" tone="current" />
          </Button>
        );
      case "lock":
        return <DrawingLockMenu key="lock" />;
      case "hide":
        return <DrawingHideMenu key="hide" />;
      case "sync":
        return <DrawingSyncMenu key="sync" />;
      case "remove":
        return <DrawingRemoveMenu key="remove" />;
    }
  };

  return (
    <Toolbar
      ariaLabel="Drawing tools"
      orientation="vertical"
      density="compact"
      scroll
    >
      {drawingToolbarSlots(context).map(slot)}
    </Toolbar>
  );
});
