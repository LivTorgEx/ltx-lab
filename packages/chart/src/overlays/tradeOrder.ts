import {
  registerOverlay,
  utils,
  type Bounding,
  type Chart,
  type Coordinate,
  type Overlay,
  type OverlayCreate,
  type OverlayFigure,
  type OverlayFilter,
} from "klinecharts";

import type { OrderSide } from "../types/client/direction";
import type { PositionOrderType } from "../types/client/order";
import { readChartTheme, type ChartTheme } from "../display/chartTheme";
import {
  formatAxisPrice,
  overlayAxisFixedLabels,
  paneAxisLabels,
  paneAxisLabelY,
  PRICE_LABEL_PADDING,
  PRICE_LABEL_TEXT_SIZE,
  registerPaneAxisLabel,
  type FixedLabel,
  type PaneAxisLabels,
} from "../display/priceScaleLabels";
import { formatBigNumber } from "../utils/number";
import { isTruthy } from "../utils/filter";
import { notifyFilledOrderSelected } from "../utils/chartEvents";
import {
  orderMarker,
  placeOrderMarkerLabel,
  type OrderMarker,
  type OrderMarkerPane,
  type OrderMarkerSize,
  type PlacedOrderMarkerLabel,
} from "../utils/orderMarker";
import {
  drawnLineParts,
  dropLineLabel,
  lineLabelPane,
  linePartsClearOfMovingLabels,
  placeClearOfLegend,
  placeLineLabel,
  type LabelSize,
  type LineLabelPane,
  type LinePart,
  type PaneBox,
  type StackedLineLabel,
} from "../legend/legendArea";
import { setTradingRow, tradingRowBox } from "../navigation/navigationArea";
import {
  holdLineUnderQuickAddButton,
  releaseLineUnderQuickAddButton,
  type TradingLinePress,
} from "./quickAddButton";
import {
  positionOrderFromTradeOrder,
  type TradeOrderFill,
} from "../utils/tradeOrderFill";
import {
  DEFAULT_TRADING_LINES,
  filledOrderSelection,
  orderPnlText,
  orderTriggerPrice,
  previewLabelShift,
  tradingLineLayout,
  type OrderPnlLabel,
  type TradingLineOptions,
} from "../position/tradingLabels";
import { HOVERED_Z_LEVEL } from "../position/overlayPool";

/** What a `tradeOrder` overlay draws: an open order line, or a filled order's marker. */
export type TradeOrderOverlayData = TradeOrderFill & {
  display_price: number;
  close_pnl: number | null;
  isActive?: boolean;
  showInfo?: boolean;
  canCancel?: boolean;
  amendable?: boolean;
  amending?: boolean;
  dragging?: boolean;
  amend_progress?: number;
  position_id?: string | null;
  trigger_price_source?: string | null;
  trigger_order_id?: string | null;
  trigger_algo_order_id?: string | null;
  preview?: boolean;
  /** How the "Est. PnL" part is stated (Display TP/SL display); Value when missing. */
  pnl_label?: OrderPnlLabel | null;
  /** Extend lines left and Label alignment of an open order line; today's when missing. */
  lines?: TradingLineOptions;
  /** A filled order's marker shows its info label on hover (Execution labels); on when missing. */
  execution_label?: boolean;
} & DiscardedMove;

/**
 * Esc ended the drag of a trading line before its release (`discardTradeOrderMove`,
 * `discardProtectionDrag`): the line is locked until the release, which sends nothing.
 */
export type DiscardedMove = { move_discarded?: boolean };

/** The chart calls that discard a trading line's drag; a klinecharts `Chart` fits them. */
export type TradeLineDragChart = {
  getOverlays(
    filter: OverlayFilter
  ): ReadonlyArray<Pick<Overlay, "id" | "extendData">>;
  overrideOverlay(override: Partial<OverlayCreate>): boolean;
};

/** The overlay template of an open order line and of a filled order's marker. */
const TRADE_ORDER_OVERLAY = "tradeOrder";
const ORDER_TYPE_LABELS: Record<PositionOrderType, string> = {
  market: "Market",
  limit: "Limit",
  stop_market: "Stop Market",
  stop_limit: "Stop Limit",
  take_profit: "Take Profit",
  take_profit_market: "Take Profit Market",
  trailing_stop_market: "Trailing Stop Market",
};
/** Inactive order triangle; its tip is the order price. */
const ORDER_MARKER_SIZE: OrderMarkerSize = { halfWidth: 8, height: 14 };
/** Gap between the triangle's base and the hover info text. */
const ORDER_MARKER_INFO_GAP = 25;
/** The cancel button's centre sits this far left of the label's start. */
const CANCEL_BUTTON_OFFSET = 12;
/** The cancel button's box, px. */
const CANCEL_BUTTON_SIZE = { width: 18, height: 22 };
/** Key of a filled marker's label among the labels placed clear of the legend, with its id. */
const ORDER_MARKER_LABEL = "order_marker_label";
/** Key of an open order line's label among the labels placed clear of the legend, with its id. */
const ORDER_LINE_LABEL = "order_line_label";
/**
 * The events an order line that cannot be dragged, and a cancel button, do not take. A press on
 * an open or trigger order's line that cannot be dragged goes to what lies under it: on the chart
 * alone it scrolls the chart, and a trading line drawn under it is held, so it is not dragged
 * (`holdLineUnderOrderLabel`).
 */
const ORDER_MOVE_EVENTS: (
  | "onPressedMoveStart"
  | "onPressedMoving"
  | "onPressedMoveEnd"
)[] = ["onPressedMoveStart", "onPressedMoving", "onPressedMoveEnd"] as const;
/**
 * The events the label of an open or trigger order line that cannot be dragged does not take:
 * all but the pointer's moves over it and its clicks. So the label under the pointer is the
 * hovered overlay, which klinecharts draws over the others, its cancel button with it, and a
 * click on it reaches no cancel button of a line drawn under it. A press on it still goes to what
 * lies under it: on the chart alone it scrolls the chart, and a trading line drawn under it is
 * held, so it is not dragged (`holdLineUnderOrderLabel`).
 */
const FIXED_LABEL_IGNORED_EVENTS: (
  | "onDoubleClick"
  | "onRightClick"
  | "onPressedMoveStart"
  | "onPressedMoving"
  | "onPressedMoveEnd"
  | "onSelected"
  | "onDeselected"
)[] = [
  "onDoubleClick",
  "onRightClick",
  "onPressedMoveStart",
  "onPressedMoving",
  "onPressedMoveEnd",
  "onSelected",
  "onDeselected",
];
/**
 * The events the hover area of an open or trigger order line (`hoverAreaFigures`) does not take:
 * all but the pointer's moves over it. A click or a press there goes to what is drawn there; a
 * trading line under its label's row is held (`holdLineUnderOrderLabel`).
 */
const HOVER_AREA_IGNORED_EVENTS: (
  | "onClick"
  | "onDoubleClick"
  | "onRightClick"
  | "onPressedMoveStart"
  | "onPressedMoving"
  | "onPressedMoveEnd"
  | "onSelected"
  | "onDeselected"
)[] = ["onClick", ...FIXED_LABEL_IGNORED_EVENTS];

function getFigureRole(figure: OverlayFigure | undefined) {
  const attrs = figure?.attrs;
  if (typeof attrs !== "object" || attrs === null || !("role" in attrs)) {
    return undefined;
  }
  return typeof attrs.role === "string" ? attrs.role : undefined;
}

/**
 * The label beyond a filled order's marker: its info (`info`, built only then) while the
 * pointer is on the marker and Display "Execution labels" is on, else none. A fill has no
 * label at rest.
 */
function filledMarkerLabel(
  order: TradeOrderOverlayData,
  info: () => string
): string | null {
  return order.showInfo && order.execution_label !== false ? info() : null;
}

/**
 * Ends the hover of the `tradeOrder` overlay `overlay`: a filled marker's info label hides. The
 * library ends an overlay's hover (`onMouseLeave`) only on a pointer move inside the chart, so
 * a pointer that leaves the chart straight from a marker would keep the label drawn.
 */
export function endTradeOrderHover(
  chart: Pick<Chart, "overrideOverlay">,
  overlay: Pick<Overlay, "id" | "extendData">
): void {
  const data = overlay.extendData;
  if (
    typeof data !== "object" ||
    data === null ||
    !("showInfo" in data) ||
    data.showInfo !== true
  ) {
    return;
  }
  // klinecharts merges `extendData` into the overlay's own: the rest is kept.
  chart.overrideOverlay({ id: overlay.id, extendData: { showInfo: false } });
}

/**
 * Esc during an order line drag: the open order line `chart` is dragging goes back to its
 * order's price and no longer follows the press. klinecharts ends a press only on its release,
 * so the line stays locked until then, and the release sends no amendment and unlocks it
 * (`endDiscardedMove`). Returns whether a line was being dragged. After a release the
 * amendment is already sent: no line is dragged, and nothing is discarded.
 */
export function discardTradeOrderMove(chart: TradeLineDragChart): boolean {
  for (const { id, extendData: order } of chart.getOverlays({
    name: TRADE_ORDER_OVERLAY,
  })) {
    if (
      typeof order !== "object" ||
      order === null ||
      !("dragging" in order) ||
      order.dragging !== true ||
      !("display_price" in order) ||
      typeof order.display_price !== "number" ||
      !("updated_at" in order) ||
      typeof order.updated_at !== "number" ||
      !("created_at" in order) ||
      typeof order.created_at !== "number"
    ) {
      continue;
    }
    const discarded: Pick<
      TradeOrderOverlayData,
      "dragging" | "move_discarded"
    > = { dragging: false, move_discarded: true };
    // The line's point as the orders layer and a release set it.
    chart.overrideOverlay({
      id,
      lock: true,
      points: [
        {
          timestamp: order.updated_at || order.created_at,
          value: order.display_price,
        },
      ],
      extendData: discarded,
    });
    return true;
  }
  return false;
}

/**
 * The release of a press whose drag Esc discarded: the line is unlocked, so the next press
 * moves it again. Returns whether the drag was discarded; its release then sends nothing.
 */
export function endDiscardedMove(
  chart: Pick<TradeLineDragChart, "overrideOverlay">,
  overlay: Pick<Overlay<DiscardedMove>, "id" | "extendData">
): boolean {
  if (overlay.extendData.move_discarded !== true) {
    return false;
  }
  const released: DiscardedMove = { move_discarded: false };
  chart.overrideOverlay({ id: overlay.id, lock: false, extendData: released });
  return true;
}

/**
 * The drawn width of a trading line label with the chart's overlay text style (text and its
 * padding). Only a centred or right-aligned label needs it.
 */
export function tradingLabelWidth(chart: Chart, text: string): number {
  const style = chart.getStyles().overlay.text;
  return (
    utils.calcTextWidth(text, style.size, style.weight, style.family) +
    style.paddingLeft +
    style.paddingRight
  );
}

/**
 * The drawn height of a trading line label's box with the chart's overlay text style (text and
 * its padding).
 */
export function tradingLabelHeight(chart: Chart): number {
  const style = chart.getStyles().overlay.text;
  return style.size + style.paddingTop + style.paddingBottom;
}

/**
 * The drawn size of a trading label's box with the chart's overlay text style (text and its
 * padding).
 */
function tradingLabelSize(chart: Chart, text: string): LabelSize {
  return {
    width: tradingLabelWidth(chart, text),
    height: tradingLabelHeight(chart),
  };
}

/**
 * A filled order's marker label `text`, placed whole in the `pane` and clear of the price pane
 * legend (`placeOrderMarkerLabel`; the overlay is on the candle pane, under the HTML legend).
 */
function placeFilledMarkerLabel(
  chart: Chart,
  overlayId: string,
  side: OrderSide,
  marker: OrderMarker,
  text: string,
  pane: OrderMarkerPane
): PlacedOrderMarkerLabel & { text: string } {
  const size = tradingLabelSize(chart, text);
  const placed = placeClearOfLegend(
    chart,
    `${ORDER_MARKER_LABEL}:${overlayId}`,
    (legend) =>
      placeOrderMarkerLabel(
        side,
        marker,
        ORDER_MARKER_INFO_GAP,
        size,
        pane,
        legend
      )
  );
  return { ...placed, text };
}

/** Colour of an order's line and labels. */
function orderColor(side: OrderSide): string {
  return side === "sell" ? "#7f1d1d" : "#14532d";
}

/**
 * Whether a preview ("SIM") line whose price is at pixel `y` of a pane `height` px tall draws
 * nothing: its price is outside the visible price range, so neither its line nor its label
 * shows. Other trading lines are drawn at their price wherever it is.
 */
export function previewOutOfView(
  preview: boolean | undefined,
  y: number,
  height: number
): boolean {
  return preview === true && (y < 0 || y > height);
}

/**
 * The room an open order line's label keeps for its cancel button, with its text `textHeight` px
 * tall (`tradingLabelHeight`): how far its box starts left of its text (`cancelGap`), and the
 * height of its row. It keeps the button's room while the order can be cancelled, and also while
 * it is busy (`amending`: its cancel or an amendment is pending), when the button is hidden. So
 * its box is the same busy or not: a label moved sideways along its line keeps its text where it
 * is when its order goes busy and back, and no other label moves for it. A preview ("SIM") line
 * has no cancel button and keeps no room for one.
 */
export function orderLabelRoom(
  order: Pick<TradeOrderOverlayData, "canCancel" | "amending" | "preview">,
  textHeight: number
): { cancelGap: number; rowHeight: number } {
  const keepsRoom =
    order.canCancel === true ||
    (order.amending === true && order.preview !== true);
  return keepsRoom
    ? {
        cancelGap: CANCEL_BUTTON_OFFSET + CANCEL_BUTTON_SIZE.width / 2,
        rowHeight: Math.max(textHeight, CANCEL_BUTTON_SIZE.height),
      }
    : { cancelGap: 0, rowHeight: textHeight };
}

/**
 * Whether an order line's label is fixed at its own place on its line (`StackedLineLabel.fixed`):
 * an open order's or a trigger order's. A position's TP/SL line (a stop market or take profit
 * market order of a position, whose drag amends the position's TP/SL) and a preview ("SIM") line
 * keep their labels' own rules.
 */
export function hasFixedLabel(
  order: Pick<TradeOrderOverlayData, "order_type" | "position_id" | "preview">
): boolean {
  const positionProtection =
    (order.order_type === "stop_market" ||
      order.order_type === "take_profit_market") &&
    typeof order.position_id === "string" &&
    order.position_id !== "";
  return order.preview !== true && !positionProtection;
}

/**
 * The events the label of the open order line `order` does not take: none while it can be
 * dragged; a fixed label (`hasFixedLabel`) takes the pointer's moves over it, so the one under
 * the pointer is drawn over the others, and its clicks; any other label takes none.
 */
function orderLabelIgnoredEvents(
  order: Pick<
    TradeOrderOverlayData,
    "amendable" | "order_type" | "position_id" | "preview"
  >
): boolean | typeof FIXED_LABEL_IGNORED_EVENTS {
  if (order.amendable === true) {
    return false;
  }
  return hasFixedLabel(order) ? FIXED_LABEL_IGNORED_EVENTS : true;
}

/**
 * Whether klinecharts holds `overlay` as its hovered overlay: from the pointer's move onto one of
 * its figures, in the pane or on the price axis, until its move onto another overlay or off them
 * all. For that long it draws the overlay over the others (`HOVERED_Z_LEVEL`). It calls the
 * overlay's `onMouseEnter` and `onMouseLeave` only when the figure the pointer comes onto or leaves
 * from takes them, and the order's price-axis label takes neither, so they do not mark the hover.
 */
function heldAsHovered(overlay: Pick<Overlay, "zLevel">): boolean {
  return overlay.zLevel === HOVERED_Z_LEVEL;
}

/**
 * The hover area of an open or trigger order line (`hasFixedLabel`) while klinecharts holds it as
 * hovered (`heldAsHovered`): its label's row `row` where the label is drawn, its cancel button and
 * the gap before its text included (a busy order's room for the button, where nothing is drawn,
 * is not), and its line on the row `lineY` in `lineParts`: from its start to the pane's right
 * edge, also under the other open and trigger order labels that lie over it, but not under a
 * position, TP/SL, alert or preview line's label (`linePartsClearOfMovingLabels`), where the
 * pointer reaches that label's line as before. klinecharts keeps the hovered overlay drawn over
 * the others while the pointer is on one of its figures, so along its label, or along its line
 * through the order labels over it, to its cancel button it stays on top and the button under the
 * pointer is its own. The area takes only the pointer's moves and draws nothing. No area at rest,
 * so the line or label under the pointer is hovered as before.
 */
function hoverAreaFigures(
  row: PaneBox,
  lineY: number,
  lineParts: readonly LinePart[]
): OverlayFigure[] {
  const rowArea: OverlayFigure = {
    type: "rect",
    ignoreEvent: HOVER_AREA_IGNORED_EVENTS,
    styles: { style: "fill", color: "transparent" },
    attrs: {
      x: row.left,
      y: row.top,
      width: row.right - row.left,
      height: row.bottom - row.top,
    },
  };
  if (lineParts.length === 0) {
    return [rowArea];
  }
  return [
    rowArea,
    {
      type: "line",
      ignoreEvent: HOVER_AREA_IGNORED_EVENTS,
      styles: { color: "transparent" },
      attrs: lineParts.map((part) => ({
        coordinates: [
          { x: part.left, y: lineY },
          { x: part.right, y: lineY },
        ],
      })),
    },
  ];
}

/** A chart the order line labels are drawn on; it is only a key here. */
type OrderLabelChart = Pick<Chart, "id">;

/** A line as drawn on the row `y`: the parts of it drawn (`drawnLineParts`). */
type DrawnLine = { y: number; parts: readonly LinePart[] };

/**
 * Where an open or trigger order line was last drawn: its pane, its label's row with the cancel
 * button's room (`null` when its label is not drawn), and its line while it takes no press (an
 * order that cannot be dragged; `null` when it can, or when no part of it is drawn).
 */
type DrawnOrderLine = {
  paneId: string;
  row: PaneBox | null;
  line: DrawnLine | null;
};

/**
 * The open and trigger order lines (`hasFixedLabel`) of each chart as last drawn, by overlay id:
 * the label rows and lines a press on a line drawn under them comes through
 * (`holdLineUnderOrderLabel`).
 */
const DRAWN_ORDER_LINES = new WeakMap<
  OrderLabelChart,
  Map<string, DrawnOrderLine>
>();

/**
 * The trading lines of each chart held by a press that started on an order's label or line over
 * them.
 */
const LINES_HELD_UNDER_LABELS = new WeakMap<OrderLabelChart, Set<string>>();

/** How close to a line figure a point is on it, px: klinecharts' hit test of a line. */
const LINE_HIT_DISTANCE = 2;

/**
 * Records the label row and the line the open or trigger order line `overlay` drew
 * (`DrawnOrderLine`); both `null` once it draws neither.
 */
function setDrawnOrderLine(
  chart: OrderLabelChart,
  overlay: Pick<Overlay, "id" | "paneId">,
  row: PaneBox | null,
  line: DrawnLine | null
): void {
  const lines = DRAWN_ORDER_LINES.get(chart);
  if (row === null && line === null) {
    lines?.delete(overlay.id);
    return;
  }
  const drawn = lines ?? new Map<string, DrawnOrderLine>();
  DRAWN_ORDER_LINES.set(chart, drawn);
  drawn.set(overlay.id, { paneId: overlay.paneId, row, line });
}

/**
 * Whether the point (`x`, `y`) lies on a drawn part of `line` as klinecharts hit-tests a
 * horizontal line figure: closer than `LINE_HIT_DISTANCE` to its row, and to the part along it.
 */
function onDrawnLine(line: DrawnLine, x: number, y: number): boolean {
  return (
    Math.abs(line.y - y) < LINE_HIT_DISTANCE &&
    line.parts.some(
      (part) =>
        Math.abs(part.left - x) +
          Math.abs(part.right - x) -
          (part.right - part.left) <
        LINE_HIT_DISTANCE + LINE_HIT_DISTANCE
    )
  );
}

/**
 * A press on a trading line (`TradingLinePress`), on a chart that gives a pane's overlays in the
 * order it draws them; a klinecharts `Chart` fits it.
 */
export type TradingLineLabelPress = TradingLinePress & {
  chart: TradingLinePress["chart"] & {
    getOverlays(
      filter: OverlayFilter
    ): ReadonlyArray<Pick<Overlay, "id" | "visible">>;
  };
};

/**
 * Whether the press `press` on a trading line lies on an open or trigger order line that
 * klinecharts draws over that line, as last drawn (`DrawnOrderLine`): on its label's row (its
 * cancel button included, edges included), or on its line where it takes no press. That label,
 * its cancel button, its hover area and that line take no press when the order cannot be
 * dragged, so klinecharts gives the press to the line under them.
 */
function onOrderLineOver({
  chart,
  overlay,
  x,
  y,
}: TradingLineLabelPress): boolean {
  const lines = DRAWN_ORDER_LINES.get(chart);
  if (
    lines === undefined ||
    lines.size === 0 ||
    x === undefined ||
    y === undefined
  ) {
    return false;
  }
  const drawn = chart.getOverlays({ paneId: overlay.paneId });
  const index = drawn.findIndex(({ id }) => id === overlay.id);
  return (
    index >= 0 &&
    drawn.slice(index + 1).some(({ id, visible }) => {
      const over = lines.get(id);
      if (!visible || over === undefined || over.paneId !== overlay.paneId) {
        return false;
      }
      const { row, line } = over;
      return (
        (row !== null &&
          x >= row.left &&
          x <= row.right &&
          y >= row.top &&
          y <= row.bottom) ||
        (line !== null && onDrawnLine(line, x, y))
      );
    })
  );
}

/**
 * A press that starts on an open or trigger order's label, or on its line while that order
 * cannot be dragged, drawn over a trading line (an open order, TP/SL, position or alert line, or
 * its label) never drags that line. klinecharts gives the line the press where the order does not
 * take it (an order that cannot be dragged, its cancel button, the hover area); the line is then
 * locked until the release (`releaseLineUnderOrderLabel`), so it does not move, and its release
 * sends nothing. A press on such a label or line off every other line reaches the chart, so a
 * press-drag that starts there scrolls it. Returns whether the line is held; its press handler
 * then does nothing else.
 */
export function holdLineUnderOrderLabel(press: TradingLineLabelPress): boolean {
  if (!onOrderLineOver(press)) {
    return false;
  }
  const { chart, overlay } = press;
  const held = LINES_HELD_UNDER_LABELS.get(chart) ?? new Set<string>();
  LINES_HELD_UNDER_LABELS.set(chart, held);
  held.add(overlay.id);
  chart.overrideOverlay({ id: overlay.id, lock: true });
  return true;
}

/**
 * The release of a press that `holdLineUnderOrderLabel` held: the line is unlocked, so the next
 * press moves it again. Returns whether the press was held; its release then sends nothing.
 */
export function releaseLineUnderOrderLabel(
  chart: TradingLinePress["chart"],
  overlay: Pick<TradingLinePress["overlay"], "id">
): boolean {
  if (LINES_HELD_UNDER_LABELS.get(chart)?.delete(overlay.id) !== true) {
    return false;
  }
  chart.overrideOverlay({ id: overlay.id, lock: false });
  return true;
}

/**
 * An open order line in a pane, with its label at its own place on its line (`orderLine`), before
 * the line labels of the draw are placed (`placeLineLabel`).
 */
type OrderLine = {
  /** The line's pixel row. */
  y: number;
  text: string;
  /** The left edge of the label's text and the cancel button's centre at its own place. */
  textX: number;
  cancelX: number;
  /**
   * How far the label's box starts left of its text, and the height of its row: with the cancel
   * button's room (`orderLabelRoom`).
   */
  cancelGap: number;
  rowHeight: number;
  /** Where the line starts with the label at its own place. */
  lineStartX: number;
  /** The label's box at its own place with its cancel button; `null` when it is not drawn. */
  label: StackedLineLabel | null;
};

/**
 * The open order line of the `tradeOrder` overlay `overlay` in `pane`, from its data alone, so
 * every draw of the pane gives it the same way (`placeLineLabel`): `null` for a filled order's
 * marker, a line without a price point, and a preview ("SIM") line whose price is outside the
 * visible price range (it draws nothing). Its label is at its Label alignment place, the cancel
 * button's room before it (`tradingLineLayout`, `orderLabelRoom`); an open or trigger order's
 * label stays there (`hasFixedLabel`). A preview line's label lies whole in the pane: on a
 * narrow pane it moves left until it ends at the price axis, and its line starts with it; one
 * wider than the pane is not drawn (`label` null).
 */
function orderLine(
  chart: Chart,
  overlay: Pick<Overlay<TradeOrderOverlayData>, "points" | "extendData">,
  pane: LineLabelPane
): OrderLine | null {
  const order = overlay.extendData;
  const price = overlay.points[0]?.value;
  if (order.isActive === false || price === undefined) {
    return null;
  }
  const y = pane.toPixel(price);
  if (previewOutOfView(order.preview, y, pane.height)) {
    return null;
  }
  const text = [
    ...(order.preview ? ["SIM"] : []),
    formatBigNumber(order.quantity, ""),
    ORDER_TYPE_LABELS[order.order_type],
    formatAxisPrice(chart, order.display_price),
    orderPnlText(order.close_pnl, orderTriggerPrice(order), order.pnl_label),
  ]
    .filter(Boolean)
    .join(" | ");
  const lines = order.lines ?? DEFAULT_TRADING_LINES;
  const labelWidth = tradingLabelWidth(chart, text);
  const { cancelGap, rowHeight } = orderLabelRoom(
    order,
    tradingLabelHeight(chart)
  );
  const layout = tradingLineLayout(
    pane.width,
    lines.alignment === "left" ? 0 : labelWidth,
    lines
  );
  const shift = order.preview
    ? previewLabelShift(
        layout.labelX - cancelGap,
        layout.labelX + labelWidth,
        pane.width
      )
    : 0;
  const textX = layout.labelX + (shift ?? 0);
  return {
    y,
    text,
    textX,
    cancelX: textX - CANCEL_BUTTON_OFFSET,
    cancelGap,
    rowHeight,
    lineStartX: Math.min(layout.lineStartX, textX),
    label:
      shift === null
        ? null
        : {
            row: tradingRowBox(
              textX - cancelGap,
              textX + labelWidth,
              y,
              rowHeight
            ),
            height: pane.height,
            width: pane.width,
            preview: order.preview === true,
            kind: "order",
            dragging: order.dragging === true,
            fixed: hasFixedLabel(order),
          },
  };
}

/**
 * Whether an order overlay draws a price label on the price axis: an open order line, but not a
 * filled order's marker or a preview line (a bot preview order, or a TP/SL dragged from a
 * position line, whose selected line already shows that price on the axis).
 */
function hasOrderAxisLabel(
  order: Pick<TradeOrderOverlayData, "isActive" | "preview">
): boolean {
  return order.isActive !== false && order.preview !== true;
}

/**
 * The row of the price-axis label of the `tradeOrder` overlay `overlay`, whose price is at
 * pixel `y`: its line's row; `null` when it draws no axis label (`hasOrderAxisLabel`).
 * klinecharts gives the data of other overlays untyped.
 */
function orderAxisLabelRow(
  overlay: Pick<Overlay, "extendData">,
  y: number
): number | null {
  const order = overlay.extendData;
  if (typeof order !== "object" || order === null) {
    return null;
  }
  const shown = hasOrderAxisLabel({
    isActive:
      "isActive" in order && typeof order.isActive === "boolean"
        ? order.isActive
        : undefined,
    preview:
      "preview" in order && typeof order.preview === "boolean"
        ? order.preview
        : undefined,
  });
  return shown ? y : null;
}

/** What the price-axis label of an open order line is drawn from. */
export type OrderAxisLabelParams = {
  /** Writes the price as the price axis does. */
  chart: Parameters<typeof formatAxisPrice>[0];
  overlay: Pick<Overlay<TradeOrderOverlayData>, "points" | "extendData">;
  /** Pixel of the line's point on the axis; `undefined` before it has one. */
  y: number | undefined;
  /**
   * The axis: its size, and whether it draws from its left edge (an axis right of the pane).
   * It is as tall as the pane.
   */
  axis: { fromZero: boolean; width: number; height: number };
  /**
   * The labels it keeps clear of (`overlayAxisFixedLabels`: klinecharts' last price label and
   * indicator value labels, which cannot move).
   */
  fixed: readonly FixedLabel[];
  /**
   * The price labels of the pane's overlays it is placed with (`paneAxisLabels`: open orders,
   * alerts, horizontal lines); `null` places it alone.
   */
  labels: PaneAxisLabels | null;
  /** Colour of the label's text: the one of the line's label in the pane. */
  textColor: string;
  theme: Pick<ChartTheme, "fontFamily">;
};

/**
 * The price label of an open order line on the price axis, at the line's row: the price of the
 * line's point (so it follows a drag and shows the pending price after one) at the symbol's
 * precision, on the order's colour, drawn like the alert and liquidation labels from the pane
 * side of the axis. No overlapping labels places it with the other overlay labels of the pane
 * (`labels`) and off `fixed` (`paneAxisLabelY`), as an alert's label. A filled order's marker
 * and a preview line have none (`hasOrderAxisLabel`).
 */
export function orderAxisLabelFigures({
  chart,
  overlay,
  y,
  axis,
  fixed,
  labels,
  textColor,
  theme,
}: OrderAxisLabelParams): OverlayFigure[] {
  const order = overlay.extendData;
  const price = overlay.points[0]?.value;
  if (y === undefined || price === undefined || !hasOrderAxisLabel(order)) {
    return [];
  }
  return [
    {
      type: "text",
      ignoreEvent: true,
      attrs: {
        x: axis.fromZero ? 0 : axis.width,
        y: paneAxisLabelY(y, axis.height, fixed, labels),
        text: formatAxisPrice(chart, price),
        align: axis.fromZero ? "left" : "right",
        baseline: "middle",
      },
      styles: {
        style: "fill",
        color: textColor,
        backgroundColor: orderColor(order.side),
        size: PRICE_LABEL_TEXT_SIZE,
        family: theme.fontFamily,
        weight: "normal",
        paddingLeft: PRICE_LABEL_PADDING,
        paddingRight: PRICE_LABEL_PADDING,
        paddingTop: PRICE_LABEL_PADDING,
        paddingBottom: PRICE_LABEL_PADDING,
        borderRadius: 2,
        borderSize: 0,
      },
    },
  ];
}

/**
 * An open order line: its line at its price, its label and cancel button on it (placed with the
 * other line labels, `placeLineLabel`), and its price on the price axis (`createYAxisFigures`).
 * An open or trigger order's label and cancel button stay at their own place on its line, busy
 * or not, whatever lies there (`hasFixedLabel`); where such labels overlap, the hovered overlay
 * is drawn over the others (klinecharts), so the label takes the pointer's moves even when it
 * cannot be dragged (`orderLabelIgnoredEvents`), while hovered its label's row and its line
 * keep it hovered on the way to its cancel button, but not under a position, TP/SL or alert
 * label (`hoverAreaFigures`), and a press on its label, or on its line while it cannot be
 * dragged, drags no line drawn under it (`holdLineUnderOrderLabel`). A TP/SL line's label
 * stays on its line: where another label or the legend takes its own place, it moves sideways
 * along its line, and its cancel button and the line's start with it; with no room on its line,
 * only its line is drawn (`labelY` null), and it can still be dragged. A busy order draws no
 * cancel button, and its label keeps the button's room (`orderLabelRoom`). A preview ("SIM")
 * line whose price is outside the visible price range draws nothing, so no label of it shows and
 * the other labels no longer keep clear of it.
 */
function openOrderLineFigures(
  chart: Chart,
  overlay: Overlay<TradeOrderOverlayData>,
  pane: LineLabelPane
): OverlayFigure[] {
  const order = overlay.extendData;
  const line = orderLine(chart, overlay, pane);
  const lineLabelKey = `${ORDER_LINE_LABEL}:${overlay.id}`;
  const placed = placeLineLabel(chart, lineLabelKey, {
    pane,
    label: line?.label ?? null,
    source: (at) => orderLine(chart, overlay, at)?.label ?? null,
  });
  if (line === null) {
    setTradingRow(chart, overlay, null);
    setDrawnOrderLine(chart, overlay, null, null);
    return [];
  }
  const color = orderColor(order.side);
  const markerY = line.y;
  const offset =
    placed === null || line.label === null
      ? 0
      : placed.box.left - line.label.row.left;
  const labelX = line.textX + offset;
  const cancelX = line.cancelX + offset;
  const labelLeft = labelX - line.cancelGap;
  const lineStartX = Math.min(line.lineStartX, labelX);
  const labelY = placed?.y ?? null;
  // No line is drawn through another line's label (`drawnLineParts`).
  const lineParts = drawnLineParts(chart, lineLabelKey, {
    y: markerY,
    left: lineStartX,
    right: pane.width,
  });
  const lineTakesPress = order.amendable === true && order.amending !== true;
  // A press on an open or trigger order's label, or on its line while it takes no press, never
  // drags a line drawn under it.
  setDrawnOrderLine(
    chart,
    overlay,
    placed !== null && line.label?.fixed === true ? placed.box : null,
    hasFixedLabel(order) && !lineTakesPress && lineParts.length > 0
      ? { y: markerY, parts: lineParts }
      : null
  );
  const rowY = labelY ?? markerY;
  // The navigation buttons keep clear of an open order's line, from its start or its cancel
  // button to the pane's right edge, as tall as its label or button, down to its label's row.
  setTradingRow(
    chart,
    overlay,
    tradingRowBox(
      Math.min(lineStartX, labelLeft),
      pane.width,
      (markerY + rowY) / 2,
      line.rowHeight + Math.abs(rowY - markerY)
    )
  );
  const lineWidth = Math.max(0, pane.width - lineStartX);
  const sweepWidth = Math.min(60, lineWidth);
  const sweepStartX =
    lineStartX +
    Math.max(0, lineWidth - sweepWidth) *
      Math.max(0, Math.min(1, order.amend_progress ?? 0));
  const sweepAlpha = [0.06, 0.12, 0.22, 0.38, 0.58, 0.38, 0.22, 0.12, 0.06];
  const sweepFigures =
    order.amending && lineWidth > 0
      ? sweepAlpha.map((alpha, index) => {
          const segmentWidth = sweepWidth / sweepAlpha.length;
          const segmentStartX = sweepStartX + segmentWidth * index;
          return {
            type: "line" as const,
            zLevel: 43,
            ignoreEvent: true,
            styles: { color: `rgba(255, 255, 255, ${alpha})`, size: 3 },
            attrs: {
              coordinates: [
                { x: segmentStartX, y: markerY },
                { x: segmentStartX + segmentWidth, y: markerY },
              ],
            },
          };
        })
      : [];

  const hoverArea =
    placed !== null && hasFixedLabel(order) && heldAsHovered(overlay)
      ? hoverAreaFigures(
          // The cancel button is drawn only while the order can be cancelled.
          order.canCancel === true
            ? placed.box
            : { ...placed.box, left: labelX },
          markerY,
          linePartsClearOfMovingLabels(chart, lineLabelKey, {
            y: markerY,
            left: lineStartX,
            right: pane.width,
          })
        )
      : [];

  return [
    // First, so the overlay's own figures take the pointer before it.
    ...hoverArea,
    lineParts.length > 0 && {
      type: "line",
      zLevel: order.preview ? 53 : 41,
      ignoreEvent: lineTakesPress ? false : ORDER_MOVE_EVENTS,
      styles: {
        color: order.amending ? "#64748b" : color,
        size: 2,
        ...(order.preview ? { style: "dashed", dashedValue: [4, 3] } : {}),
      },
      attrs: lineParts.map((part) => ({
        coordinates: [
          { x: part.left, y: markerY },
          { x: part.right, y: markerY },
        ],
      })),
    },
    ...sweepFigures,
    labelY !== null && {
      type: "text",
      zLevel: order.preview ? 54 : 42,
      ignoreEvent: orderLabelIgnoredEvents(order),
      styles: { backgroundColor: color },
      attrs: {
        x: labelX,
        y: labelY,
        text: line.text,
        baseline: "center",
      },
    },
    labelY !== null &&
      order.canCancel && {
        type: "text",
        zLevel: 52,
        ignoreEvent: ORDER_MOVE_EVENTS,
        styles: {
          color: "#ffffff",
          size: 14,
          weight: "bold",
          backgroundColor: color,
        },
        attrs: {
          x: cancelX,
          y: labelY,
          width: CANCEL_BUTTON_SIZE.width,
          height: CANCEL_BUTTON_SIZE.height,
          text: "✖",
          align: "center",
          baseline: "middle",
          role: "delete-button",
        },
      },
  ].filter(isTruthy);
}

/**
 * A filled order's marker at its point (`point`), with its info label beyond it while the
 * pointer is on it (`filledMarkerLabel`). A filled order has no line, so no line label and no
 * navigation row; a preview ("SIM") marker outside the visible price range draws nothing.
 */
function filledMarkerFigures(
  chart: Chart,
  overlay: Overlay<TradeOrderOverlayData>,
  point: Coordinate | undefined,
  bounding: Bounding
): OverlayFigure[] {
  setTradingRow(chart, overlay, null);
  setDrawnOrderLine(chart, overlay, null, null);
  dropLineLabel(chart, `${ORDER_LINE_LABEL}:${overlay.id}`);
  const order = overlay.extendData;
  if (
    point === undefined ||
    previewOutOfView(order.preview, point.y, bounding.height)
  ) {
    return [];
  }
  const color = orderColor(order.side);
  const marker = orderMarker(order.side, point.x, point.y, ORDER_MARKER_SIZE);
  const markerLabel = filledMarkerLabel(order, () =>
    [
      `${order.side.toUpperCase()} ${ORDER_TYPE_LABELS[order.order_type]} ${order.status.replaceAll("_", " ")}`,
      `${formatBigNumber(order.filled_quantity, "")}/${formatBigNumber(order.quantity, "")} filled`,
      `@ ${formatAxisPrice(chart, order.display_price)}`,
      orderPnlText(order.close_pnl, orderTriggerPrice(order), order.pnl_label),
    ]
      .filter(Boolean)
      .join(" | ")
  );
  const placedMarkerLabel =
    markerLabel === null
      ? null
      : placeFilledMarkerLabel(
          chart,
          overlay.id,
          order.side,
          marker,
          markerLabel,
          bounding
        );
  return [
    {
      type: "polygon",
      zLevel: 41,
      styles: { color },
      attrs: { coordinates: marker.points },
    },
    placedMarkerLabel !== null && {
      type: "text",
      zLevel: 42,
      ignoreEvent: true,
      styles: { backgroundColor: color },
      attrs: {
        x: placedMarkerLabel.x,
        y: placedMarkerLabel.y,
        text: placedMarkerLabel.text,
        baseline: "center",
        align: "center",
      },
    },
  ].filter(isTruthy);
}

/**
 * An order: an open order's line with its label and cancel button in the pane and its price on
 * the price axis, or a filled order's marker.
 */
registerOverlay<TradeOrderOverlayData>({
  name: TRADE_ORDER_OVERLAY,
  totalStep: 2,
  lock: false,
  zLevel: 40,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,

  onMouseEnter: ({ overlay }) => {
    overlay.extendData.showInfo = true;
    return true;
  },
  onMouseLeave: ({ overlay }) => {
    overlay.extendData.showInfo = false;
    return true;
  },

  onRemoved: ({ chart, overlay }) => {
    setTradingRow(chart, overlay, null);
    setDrawnOrderLine(chart, overlay, null, null);
    dropLineLabel(chart, `${ORDER_LINE_LABEL}:${overlay.id}`);
  },

  onPressedMoveStart: (press) => {
    if (holdLineUnderQuickAddButton(press) || holdLineUnderOrderLabel(press)) {
      return true;
    }
    const { overlay } = press;
    if (overlay.extendData.amendable && !overlay.extendData.amending) {
      overlay.extendData.dragging = true;
    }
    return true;
  },

  onPressedMoveEnd: ({ overlay, chart }) => {
    if (
      releaseLineUnderQuickAddButton(chart, overlay) ||
      releaseLineUnderOrderLabel(chart, overlay)
    ) {
      return true;
    }
    if (endDiscardedMove(chart, overlay)) {
      return true;
    }
    const order = overlay.extendData;
    const newPrice = overlay.points[0]?.value;
    let pendingPrice: number | undefined;
    order.dragging = false;
    if (order.amendable && !order.amending) {
      if (
        typeof newPrice === "number" &&
        Number.isFinite(newPrice) &&
        newPrice > 0 &&
        newPrice !== order.display_price
      ) {
        const isStopLoss = order.order_type === "stop_market";
        const isTakeProfit = order.order_type === "take_profit_market";
        if ((isStopLoss || isTakeProfit) && order.position_id) {
          window.dispatchEvent(
            new CustomEvent("trading-position-protection-amend", {
              detail: {
                orderId: order.external_order_id,
                positionId: order.position_id,
                symbolKey: order.symbol_key,
                orderType: order.order_type,
                triggerAlgoOrderId: order.trigger_algo_order_id,
                priceSource: order.trigger_price_source,
                newPrice,
                onPending: (price: number) => {
                  pendingPrice = price;
                },
              },
            })
          );
        } else {
          window.dispatchEvent(
            new CustomEvent("trading-order-amend", {
              detail: {
                orderId: order.external_order_id,
                symbolKey: order.symbol_key,
                oldPrice: order.display_price,
                newPrice,
                onPending: (price: number) => {
                  pendingPrice = price;
                },
              },
            })
          );
        }
      }
      const displayPrice = pendingPrice ?? order.display_price;
      chart.overrideOverlay({
        id: overlay.id,
        points: [
          {
            timestamp: order.updated_at || order.created_at,
            value: displayPrice,
          },
        ],
        extendData: {
          ...order,
          display_price: displayPrice,
          amendable: pendingPrice == null ? order.amendable : false,
          amending: pendingPrice != null,
          amend_progress: pendingPrice == null ? order.amend_progress : 0,
          dragging: false,
        },
      });
    }
    return true;
  },

  onClick: (event) => {
    const { overlay, figure, chart } = event;
    if (getFigureRole(figure) === "delete-button") {
      window.dispatchEvent(
        new CustomEvent("trading-order-delete", {
          detail: {
            orderId: overlay.extendData.external_order_id,
            triggerOrderId: overlay.extendData.trigger_order_id,
            triggerAlgoOrderId: overlay.extendData.trigger_algo_order_id,
            orderType: overlay.extendData.order_type,
          },
        })
      );
      return true;
    }
    // A filled order's marker opens its chart's fill popover at the click.
    if (overlay.extendData.isActive === false) {
      notifyFilledOrderSelected(
        filledOrderSelection(
          positionOrderFromTradeOrder(overlay.extendData),
          chart.id,
          event
        )
      );
      return true;
    }
    return false;
  },

  createPointFigures: ({ coordinates, bounding, overlay, chart, yAxis }) =>
    overlay.extendData.isActive === false
      ? filledMarkerFigures(chart, overlay, coordinates[0], bounding)
      : openOrderLineFigures(chart, overlay, lineLabelPane(bounding, yAxis)),

  createYAxisFigures: (params) => {
    const { chart, coordinates, bounding, overlay, yAxis } = params;
    // A filled order's marker (a chart can hold many) reads none of the other labels.
    if (!hasOrderAxisLabel(overlay.extendData)) {
      return [];
    }
    return orderAxisLabelFigures({
      chart,
      overlay,
      y: coordinates[0]?.y,
      axis: {
        fromZero: yAxis?.isFromZero() ?? true,
        width: bounding.width,
        height: bounding.height,
      },
      fixed: overlayAxisFixedLabels(params),
      labels: paneAxisLabels(params),
      textColor: chart.getStyles().overlay.text.color,
      theme: readChartTheme(chart.getDom()),
    });
  },
});

// An open order's price-axis label keeps its side of the last price label while the last price
// moves back and forth over the order's price.
registerPaneAxisLabel(TRADE_ORDER_OVERLAY, orderAxisLabelRow, true);
