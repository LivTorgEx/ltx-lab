import {
  useState,
  type ComponentProps,
  type RefObject,
  type ReactNode,
} from "react";
import { Text } from "@livtorgex/ui-kit";

import { useCompareChange } from "../compare/useCompareChange";
import {
  ChartContextMenu,
  type ChartDrawingMenuRequest,
} from "../contextMenu/ChartContextMenu";
import {
  PriceScaleCorner,
  type PriceScaleMenuOptions,
} from "../display/PriceScaleCorner";
import { DrawingSelectionBar } from "../drawings/DrawingSelectionBar";
import { useDrawingTemplates } from "../drawings/DrawingTemplateMenu";
import {
  drawingContextMenuItems,
  drawingMenuActions,
  selectedMenuTarget,
  type DrawingMenuTarget,
} from "../drawings/drawingContextMenuItems";
import { useDrawingSession } from "../drawings/drawingSessionContext";
import { timeframeVisibilityInterval } from "../drawings/intervalVisibility";
import type { ChartDrawingTemplate } from "../drawings/types";
import { useApplePlatform } from "./useChartHotkeys";

/** The price-scale corner of the viewport; Merge all scales into one comes with `compare`. */
export type ViewportPriceScaleCorner = Omit<
  PriceScaleMenuOptions,
  "onMergeScales"
> & {
  /** The chart draws compare symbols: Merge all scales into one changes their list. */
  compare: boolean;
};

/**
 * The price-axis menu options of a corner: with `compare`, Merge all scales into one is one
 * undo entry of the compare list (call it inside the chart's undo history). The corner's
 * menu, the price axis' right-click menu and Quick search show these rows.
 */
export function usePriceAxisOptions(
  corner: ViewportPriceScaleCorner | undefined
): PriceScaleMenuOptions | undefined {
  const changeCompare = useCompareChange(corner?.name ?? "");
  if (corner === undefined) {
    return undefined;
  }
  const { compare, ...options } = corner;
  return compare
    ? {
        ...options,
        onMergeScales: () => changeCompare({ kind: "merge_scales" }),
      }
    : options;
}

/**
 * The floating toolbar of the selection (`DrawingSelectionBar`). The viewport shares its name
 * dialog of Save drawing template as… and its saved templates with the drawing context menu.
 */
export type ViewportDrawingSelection = Omit<
  ComponentProps<typeof DrawingSelectionBar>,
  "templateSaveOpen" | "onTemplateSaveOpenChange" | "templates"
>;

/**
 * The chart's right-click menus (`ChartContextMenu`). The viewport adds the price-axis menu of
 * its corner and the drawing menu of the selection's drawings (`drawingContextMenuItems`).
 */
export type ViewportContextMenu = Omit<
  ComponentProps<typeof ChartContextMenu>,
  "priceAxis" | "drawingMenuItems"
>;

const NO_TEMPLATES: readonly ChartDrawingTemplate[] = [];

type Props = {
  chartRef: RefObject<HTMLDivElement | null>;
  chartHeight: number;
  tokenPresent: boolean;
  /**
   * Layers that float over the chart canvas (legend, navigation buttons, drawing hint). They
   * place themselves inside this `relative` container.
   */
  floating?: ReactNode;
  /** Drawn before the chart canvas (the symbol watermark), so the series draws over it. */
  underlay?: ReactNode;
  /**
   * The corner under the price axis (gear, Auto, Log), over the canvas; omitted: no corner.
   * With `compare`, its Merge all scales into one is one undo entry of the compare list.
   */
  priceScaleCorner?: ViewportPriceScaleCorner;
  /** The floating toolbar of the selected drawings; omitted: none. */
  drawingSelection?: ViewportDrawingSelection;
  /**
   * The right-click menus; omitted: none. A right-click on a price axis opens the corner's
   * menu (the chart menu without a corner); on a stored drawing, the drawing menu (the chart
   * menu without `drawingSelection`, whose bar holds the template name dialog).
   */
  contextMenu?: ViewportContextMenu;
};

export function KLineChartViewport({
  chartRef,
  chartHeight,
  tokenPresent,
  floating,
  underlay,
  priceScaleCorner,
  drawingSelection,
  contextMenu,
}: Props) {
  // The viewport renders inside the chart's undo history, so the corner's merge records there.
  // The corner's menu options; a right-click on a price axis opens the same rows.
  const priceAxis = usePriceAxisOptions(priceScaleCorner);
  const session = useDrawingSession();
  const apple = useApplePlatform();

  // The one selected stored drawing, as the bar finds it: its saved templates and the bar's
  // name dialog of Save drawing template as…, which both the bar and the drawing menu open.
  const selectionTarget = session === null ? null : selectedMenuTarget(session);
  const single =
    selectionTarget?.kind === "stored" && selectionTarget.drawings.length === 1
      ? (selectionTarget.drawings[0] ?? null)
      : null;
  const singleId = single?.id ?? null;
  /** The drawing whose template name dialog is open; another selection closes it. */
  const [templateSaveFor, setTemplateSaveFor] = useState<string | null>(null);
  const [templateSaveSelection, setTemplateSaveSelection] = useState(singleId);
  if (templateSaveSelection !== singleId) {
    setTemplateSaveSelection(singleId);
    setTemplateSaveFor(null);
  }
  const templateSaveOpen =
    templateSaveFor !== null && templateSaveFor === singleId;
  // The saved templates of the selected drawing's tool, one list for the bar (its Template
  // menu, More and name dialog save and remove them) and the drawing menu's Template ›, so a
  // template saved or removed shows in both. Storage errors go to the bar's `onStorageError`.
  const templates = useDrawingTemplates(
    drawingSelection === undefined ? null : (single?.tool ?? null),
    drawingSelection?.onStorageError
  );

  const corner =
    priceAxis === undefined ? null : <PriceScaleCorner {...priceAxis} />;

  const selectionTimeframe = drawingSelection?.timeframe ?? null;
  const drawingMenuItems =
    drawingSelection === undefined
      ? undefined
      : ({ drawings, session: menuSession }: ChartDrawingMenuRequest) => {
          const target: DrawingMenuTarget = { kind: "stored", drawings };
          const [first] = drawings;
          // Template › shows for one drawing, which the right-click selected.
          const selected =
            drawings.length === 1 &&
            first !== undefined &&
            first.id === singleId
              ? first.id
              : null;
          return drawingContextMenuItems(
            target,
            {
              syncAvailable: menuSession.syncAvailable,
              interval:
                selectionTimeframe === null || !(selectionTimeframe > 0)
                  ? null
                  : timeframeVisibilityInterval(selectionTimeframe),
              templates: selected === null ? NO_TEMPLATES : templates.templates,
              apple,
            },
            drawingMenuActions(menuSession, target, () =>
              setTemplateSaveFor(selected)
            )
          );
        };

  return (
    // A flex item beside the drawing toolbar. klinecharts gives its pane separators the chart's
    // width in px, so without `min-w-0` the viewport could not shrink below the width the chart
    // last had: when the toolbar appears (Drawings panel on, compact to desktop) the chart would
    // keep that width and its price axis would run past the card.
    <div
      className="relative min-h-0 w-full min-w-0"
      style={{ height: chartHeight, minHeight: 0 }}
    >
      {tokenPresent ? (
        <>
          {underlay}
          <div
            ref={chartRef}
            // The library's panes and axes clip (`overflow: hidden`). A page rule such as
            // `* { scrollbar-gutter: stable }` would keep a scrollbar's width free inside each
            // of them and cut the right edge of the series and the price axis; inside the
            // chart no element keeps that room.
            className="min-h-0 w-full [&_*]:[scrollbar-gutter:auto]!"
            style={{ height: Math.max(0, chartHeight) }}
          />
          {floating}
          {drawingSelection === undefined ? null : (
            <DrawingSelectionBar
              {...drawingSelection}
              templates={templates}
              templateSaveOpen={templateSaveOpen}
              onTemplateSaveOpenChange={(open) =>
                setTemplateSaveFor(open ? singleId : null)
              }
            />
          )}
          {contextMenu === undefined ? null : (
            <ChartContextMenu
              {...contextMenu}
              {...(priceAxis === undefined ? {} : { priceAxis })}
              {...(drawingMenuItems === undefined ? {} : { drawingMenuItems })}
            />
          )}
          {corner}
        </>
      ) : (
        <div className="flex h-full items-center justify-center">
          <Text variant="body-sm" tone="muted">
            Select a market to load chart data.
          </Text>
        </div>
      )}
    </div>
  );
}
