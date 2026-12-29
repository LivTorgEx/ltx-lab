import { registerOverlay, type Chart, type OverlayFigure } from "klinecharts";

import { PRICE_LABEL_HEIGHT } from "../display/priceScaleLabels";
import type { PaneBox } from "../legend/legendArea";

/** Name of the Plus button overlay (`components/KLineChartQuickAddButton.tsx`). */
export const QUICK_ADD_BUTTON_OVERLAY = "quickAddButton";

/**
 * Side of the square button, px: as tall as the crosshair price label it sits next to, like
 * TradingView's Plus button (a 21 px square next to its 21 px label).
 */
const BUTTON_SIZE = PRICE_LABEL_HEIGHT;

/** Gap between the button and the price axis, px. */
const BUTTON_GAP = 1;

/** Radius of the icon's circle, px: 16 px across in the square, like TradingView's. */
const ICON_RADIUS = 7.5;

/** Length of each "+" arm from the centre pixel, px: a 7 px "+", like TradingView's. */
const PLUS_ARM = 3;

/**
 * The button's z-level: above every other overlay of its pane. klinecharts raises the overlay
 * under the pointer above all the others while it is hovered (to `Number.MAX_SAFE_INTEGER`),
 * so an order or alert line hovered on the way to the button would lie over it and take its
 * click. The button keeps this z-level (`fixedZLevel`), which lies above that raise.
 */
export const QUICK_ADD_BUTTON_Z_LEVEL = Number.MAX_VALUE;

/** What the Plus button draws (`overlay.extendData`): its price and the chart theme's colours. */
export type QuickAddButtonExtendData = {
  price: number;
  /** Side of the price axis: the button sits at the pane's edge next to it. */
  side: "left" | "right";
  /** Colour of the square. */
  fill: string;
  /** Colour of the square's border. */
  border: string;
  /** Colour of the icon (a "+" in a circle). */
  text: string;
};

/** Where the Plus button is drawn. */
export type QuickAddButtonFigureParams = {
  /** Height of the crosshair price in the pane, px. */
  y: number;
  /** Width of the pane, px: its edge next to a right price axis. */
  paneWidth: number;
  data: Pick<QuickAddButtonExtendData, "side" | "fill" | "border" | "text">;
};

/** The x of the button's centre in its pane. */
function buttonCentreX(
  paneWidth: number,
  side: QuickAddButtonExtendData["side"]
): number {
  const half = BUTTON_SIZE / 2;
  return side === "right" ? paneWidth - BUTTON_GAP - half : BUTTON_GAP + half;
}

/**
 * The button's square in its pane (`quickAddButtonFigures`): as tall as the crosshair price
 * label, centred on its height, at the pane's edge next to the price axis.
 */
export function quickAddButtonBox({
  y,
  paneWidth,
  data,
}: Pick<QuickAddButtonFigureParams, "y" | "paneWidth"> & {
  data: Pick<QuickAddButtonExtendData, "side">;
}): PaneBox {
  const half = BUTTON_SIZE / 2;
  const centreX = buttonCentreX(paneWidth, data.side);
  return {
    left: centreX - half,
    top: y - half,
    right: centreX + half,
    bottom: y + half,
  };
}

/**
 * The Plus button: a square as tall as the crosshair price label, centred on its height, at
 * the pane's edge next to the price axis (never on the axis), with TradingView's icon, a "+"
 * in a circle. klinecharts draws a 1 px straight line half a pixel right of (below) its
 * coordinate, so it covers whole pixels; the circle is centred on the "+" drawn that way.
 */
export function quickAddButtonFigures({
  y,
  paneWidth,
  data,
}: QuickAddButtonFigureParams): OverlayFigure[] {
  const centreX = buttonCentreX(paneWidth, data.side);
  const box = quickAddButtonBox({ y, paneWidth, data });
  const plusLine = { style: "solid", size: 1, color: data.text };
  return [
    {
      type: "rect",
      attrs: {
        x: box.left,
        y: box.top,
        width: BUTTON_SIZE,
        height: BUTTON_SIZE,
      },
      styles: {
        style: "stroke_fill",
        color: data.fill,
        borderColor: data.border,
        borderSize: 1,
        borderRadius: 2,
      },
    },
    {
      type: "circle",
      attrs: { x: centreX + 0.5, y: y + 0.5, r: ICON_RADIUS },
      styles: { style: "stroke", borderColor: data.text, borderSize: 1 },
    },
    {
      type: "line",
      attrs: {
        coordinates: [
          { x: centreX - PLUS_ARM, y },
          { x: centreX + PLUS_ARM + 1, y },
        ],
      },
      styles: plusLine,
    },
    {
      type: "line",
      attrs: {
        coordinates: [
          { x: centreX, y: y - PLUS_ARM },
          { x: centreX, y: y + PLUS_ARM + 1 },
        ],
      },
      styles: plusLine,
    },
  ];
}

// A press on the Plus button over a trading line

/** A chart the Plus button is drawn on; it is only a key here. */
type ButtonChart = Pick<Chart, "id">;

/** Where a chart's Plus button was last drawn: its pane and its square there. */
export type QuickAddButtonPlace = { paneId: string; box: PaneBox };

const BUTTON_PLACES = new WeakMap<ButtonChart, QuickAddButtonPlace>();

/** The trading lines of each chart held by a press that started on its Plus button. */
const HELD_LINES = new WeakMap<ButtonChart, Set<string>>();

/** Records where the Plus button of `chart` was last drawn; `null` once it is not drawn. */
export function setQuickAddButtonPlace(
  chart: ButtonChart,
  place: QuickAddButtonPlace | null
): void {
  if (place === null) {
    BUTTON_PLACES.delete(chart);
  } else {
    BUTTON_PLACES.set(chart, place);
  }
}

/**
 * Whether the point (`x`, `y`) of the pane `paneId` lies on the Plus button of `chart` as it
 * was last drawn, edges included, as klinecharts hit-tests the button's square for its click.
 */
function onQuickAddButton(
  chart: ButtonChart,
  paneId: string,
  point: { x?: number; y?: number }
): boolean {
  const place = BUTTON_PLACES.get(chart);
  const { x, y } = point;
  return (
    place !== undefined &&
    place.paneId === paneId &&
    x !== undefined &&
    y !== undefined &&
    x >= place.box.left &&
    x <= place.box.right &&
    y >= place.box.top &&
    y <= place.box.bottom
  );
}

/** A press on a trading line: its chart, its overlay and the press point in its pane. */
export type TradingLinePress = {
  chart: Pick<Chart, "id" | "overrideOverlay">;
  overlay: { id: string; paneId: string };
  x?: number;
  y?: number;
};

/**
 * A press that starts on the Plus button over a trading line (an open order, position or alert
 * line, or its label) only clicks the button. The button is locked, so klinecharts gives the
 * press to the line under it, exactly where the line takes a press; the line is then locked
 * until the release (`releaseLineUnderQuickAddButton`), so a click that slips a pixel never
 * moves it, and its release sends nothing. A press on the button off every line reaches the
 * chart, so a press-drag that starts there scrolls it. Returns whether the line is held; its
 * press handler then does nothing else.
 */
export function holdLineUnderQuickAddButton({
  chart,
  overlay,
  x,
  y,
}: TradingLinePress): boolean {
  if (!onQuickAddButton(chart, overlay.paneId, { x, y })) {
    return false;
  }
  const held = HELD_LINES.get(chart) ?? new Set<string>();
  HELD_LINES.set(chart, held);
  held.add(overlay.id);
  chart.overrideOverlay({ id: overlay.id, lock: true });
  return true;
}

/**
 * The release of a press that `holdLineUnderQuickAddButton` held: the line is unlocked, so the
 * next press moves it again. Returns whether the press was held; its release then sends nothing.
 */
export function releaseLineUnderQuickAddButton(
  chart: TradingLinePress["chart"],
  overlay: Pick<TradingLinePress["overlay"], "id">
): boolean {
  if (HELD_LINES.get(chart)?.delete(overlay.id) !== true) {
    return false;
  }
  chart.overrideOverlay({ id: overlay.id, lock: false });
  return true;
}

/**
 * The Plus button at the crosshair price (`quickAddButtonFigures`), above every other overlay
 * of its pane (`QUICK_ADD_BUTTON_Z_LEVEL`). It is locked: a press does not move it and passes
 * on to what lies under it (a trading line there is held, `holdLineUnderQuickAddButton`). A
 * click runs the overlay's `onClick`, which opens the chart's Plus menu. The point is
 * `{ value }` only: it does not follow a bar.
 */
registerOverlay<QuickAddButtonExtendData>({
  name: QUICK_ADD_BUTTON_OVERLAY,
  totalStep: 2,
  lock: true,
  zLevel: QUICK_ADD_BUTTON_Z_LEVEL,
  fixedZLevel: true,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  onRemoved: ({ chart }) => {
    setQuickAddButtonPlace(chart, null);
  },
  createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
    const point = coordinates[0];
    if (point === undefined) {
      setQuickAddButtonPlace(chart, null);
      return [];
    }
    const params: QuickAddButtonFigureParams = {
      y: point.y,
      paneWidth: bounding.width,
      data: overlay.extendData,
    };
    setQuickAddButtonPlace(chart, {
      paneId: overlay.paneId,
      box: quickAddButtonBox(params),
    });
    return quickAddButtonFigures(params);
  },
});
