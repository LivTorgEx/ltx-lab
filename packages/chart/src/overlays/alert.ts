import {
  registerOverlay,
  type Chart,
  type Overlay,
  type OverlayFigure,
} from "klinecharts";

import type {
  AlertDeleteDetail,
  AlertDraggedDetail,
} from "../types/chartEvents";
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
import { isTruthy } from "../utils/filter";
import { lastClosePrice } from "../utils/lastClosePrice";
import { alertLineColor } from "../position/tradingLabels";
import {
  drawnLineParts,
  dropLineLabel,
  lineLabelPane,
  placeLineLabel,
  type LineLabelPane,
  type StackedLineLabel,
} from "../legend/legendArea";
import { setTradingRow, tradingRowBox } from "../navigation/navigationArea";
import {
  holdLineUnderQuickAddButton,
  releaseLineUnderQuickAddButton,
} from "./quickAddButton";
import {
  holdLineUnderOrderLabel,
  releaseLineUnderOrderLabel,
  tradingLabelHeight,
  tradingLabelWidth,
} from "./tradeOrder";

/** What an `alert` overlay draws: a price alert line. */
export type AlertOverlayData = {
  id: string;
  price: number;
  label: string;
  color?: string;
  isLoading?: boolean;
  /** The alert can still trigger; an inactive alert is drawn dimmed. Active when missing. */
  active?: boolean;
};

/** The overlay template of a price alert line. */
const ALERT_OVERLAY = "alert";
/** Colour of an alert line without its own. */
const DEFAULT_ALERT_COLOR = "#ea580c";
/** The line and its label start at this share of the pane's width where the label fits. */
const LABEL_START_SHARE = 0.24;
/** The delete button's centre sits this far left of the label's start. */
const DELETE_BUTTON_OFFSET = 12;
/** The delete button's box, px. */
const DELETE_BUTTON_SIZE = { width: 18, height: 22 };
/** The label's start nearest the pane's left edge that keeps its delete button whole in the pane. */
const MIN_LABEL_X = DELETE_BUTTON_OFFSET + DELETE_BUTTON_SIZE.width / 2;
/** Ends a message cut short to fit the pane. */
const CUT_MARK = "…";
/** Key of an alert line's label among the labels placed clear of the legend, with its id. */
const ALERT_LABEL = "alert_label";

/** What an alert line's label in the pane is placed from. */
export type AlertLabelParams = {
  /** The alert's message. */
  label: string;
  /** The alert's price as the price axis writes it. */
  priceText: string;
  /** Waiting for an update: the text ends with " …". */
  isLoading: boolean;
  /** The pane's width, px: the price axis starts there. */
  paneWidth: number;
  /** The drawn width of a label's text with its padding (`tradingLabelWidth`). */
  measure: (text: string) => number;
};

/** An alert line's label in the pane: where it and the line start, what it reads, its width. */
export type AlertLabelPlace = { x: number; text: string; width: number };

/**
 * An alert line's label in the pane: "message | price" at its share of the pane's width, moved
 * left on a narrow pane so that it ends at the pane's right edge, never under the price axis.
 * When it does not fit even from the left edge (its delete button still whole in the pane), it
 * reads only the message, because the line's price-axis label on the same row shows the price.
 * A message still wider than that is cut short with "…".
 */
export function alertLabelPlace({
  label,
  priceText,
  isLoading,
  paneWidth,
  measure,
}: AlertLabelParams): AlertLabelPlace {
  const pending = isLoading ? " …" : "";
  const start = paneWidth * LABEL_START_SHARE;
  const leftmost = Math.min(start, MIN_LABEL_X);
  const room = paneWidth - leftmost;
  const placed = (text: string): AlertLabelPlace => {
    const width = measure(text);
    return {
      x: Math.max(leftmost, Math.min(start, paneWidth - width)),
      text,
      width,
    };
  };
  const full = `${label} | ${priceText}${pending}`;
  if (measure(full) <= room) {
    return placed(full);
  }
  const message = `${label}${pending}`;
  if (measure(message) <= room) {
    return placed(message);
  }
  // The longest start of the message that fits with the cut mark.
  const characters = Array.from(label);
  const cut = (length: number) =>
    `${characters.slice(0, length).join("").trimEnd()}${CUT_MARK}${pending}`;
  let fits = 0;
  let tooLong = characters.length;
  while (tooLong - fits > 1) {
    const middle = Math.floor((fits + tooLong) / 2);
    if (measure(cut(middle)) <= room) {
      fits = middle;
    } else {
      tooLong = middle;
    }
  }
  return placed(cut(fits));
}

/**
 * The colour the line is drawn in: dimmed while waiting for an update ("locked/pending") and
 * when it can no longer trigger.
 */
function drawnAlertColor(data: AlertOverlayData): string {
  const { isLoading = false, active = true } = data;
  return alertLineColor(data.color ?? DEFAULT_ALERT_COLOR, {
    isLoading,
    active,
  });
}

/** What the price-axis label of an alert line is drawn from. */
export type AlertAxisLabelParams = {
  /** Writes the price as the price axis does. */
  chart: Parameters<typeof formatAxisPrice>[0];
  overlay: Pick<Overlay<AlertOverlayData>, "points" | "extendData">;
  /** Pixel of the line's point on the axis; `undefined` before it has one. */
  y: number | undefined;
  /**
   * The axis: its width and height, and whether it draws from its left edge (an axis right of
   * the pane).
   */
  axis: { fromZero: boolean; width: number; height: number };
  /**
   * The labels it keeps clear of (`overlayAxisFixedLabels`: klinecharts' last price label and
   * indicator value labels, which cannot move).
   */
  fixed: readonly FixedLabel[];
  /**
   * The price labels of the pane's overlays it is placed with (`paneAxisLabels`: alerts, open
   * orders, horizontal lines); `null` places it alone.
   */
  labels: PaneAxisLabels | null;
  theme: Pick<ChartTheme, "background" | "fontFamily">;
};

/**
 * The price label of an alert line on the price axis: the price of the line's point (so it
 * follows a drag) at the symbol's precision, on the line's colour, drawn like the liquidation
 * and horizontal line labels, from the pane side of the axis (an axis on the left draws from
 * its right edge, as klinecharts' labels). No overlapping labels places it with the other
 * overlay labels of the pane (`labels`) and off `fixed` (`paneAxisLabelY`), as a horizontal
 * line's label.
 */
export function alertAxisLabelFigures({
  chart,
  overlay,
  y,
  axis,
  fixed,
  labels,
  theme,
}: AlertAxisLabelParams): OverlayFigure[] {
  const price = overlay.points[0]?.value;
  if (y === undefined || price === undefined) {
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
        color: theme.background,
        backgroundColor: drawnAlertColor(overlay.extendData),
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

function getFigureRole(figure: OverlayFigure | undefined) {
  const attrs = figure?.attrs;
  if (typeof attrs !== "object" || attrs === null || !("role" in attrs)) {
    return undefined;
  }

  const { role } = attrs;
  return typeof role === "string" ? role : undefined;
}

/**
 * An alert line in a pane, with its label at its own place on its line (`alertLine`), before the
 * line labels of the draw are placed (`placeLineLabel`).
 */
type AlertLine = {
  /** The line's pixel row: its point's price's. */
  y: number;
  text: string;
  /** The left edge of the label's text at its own place, where the line starts. */
  textX: number;
  /** The label's box at its own place with its delete button. */
  label: StackedLineLabel;
};

/**
 * The alert line of the `alert` overlay `overlay` in `pane`, from its data alone, so every draw
 * of the pane gives it the same way (`placeLineLabel`): its label where `alertLabelPlace` puts
 * it, the delete button before it; `null` without a price point.
 */
function alertLine(
  chart: Chart,
  overlay: Pick<Overlay<AlertOverlayData>, "points" | "extendData">,
  pane: LineLabelPane
): AlertLine | null {
  const price = overlay.points[0]?.value;
  if (price === undefined) {
    return null;
  }
  const y = pane.toPixel(price);
  const { isLoading = false } = overlay.extendData;
  const { x, text, width } = alertLabelPlace({
    label: overlay.extendData.label,
    // The price as the price axis writes it (the symbol's price precision).
    priceText: formatAxisPrice(chart, overlay.extendData.price),
    isLoading,
    paneWidth: pane.width,
    measure: (labelText) => tradingLabelWidth(chart, labelText),
  });
  const deleteLeft = x - DELETE_BUTTON_OFFSET - DELETE_BUTTON_SIZE.width / 2;
  const rowHeight = Math.max(
    tradingLabelHeight(chart),
    DELETE_BUTTON_SIZE.height
  );
  return {
    y,
    text,
    textX: x,
    label: {
      row: tradingRowBox(deleteLeft, x + width, y, rowHeight),
      height: pane.height,
      width: pane.width,
      kind: "alert",
    },
  };
}

/**
 * A price alert line: the line with its label and delete button in the pane, and the price on
 * the price axis. The axis label replaces klinecharts' default one, which shows only while the
 * line is selected.
 */
registerOverlay<AlertOverlayData>({
  name: ALERT_OVERLAY,
  totalStep: 2,
  lock: false,
  zLevel: 46,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: false,

  onPressedMoveStart: (press) => {
    if (!holdLineUnderQuickAddButton(press)) {
      holdLineUnderOrderLabel(press);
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
    if (overlay.extendData.isLoading) {
      return true;
    }

    const point = overlay.points?.[0];
    if (point?.value !== undefined) {
      window.dispatchEvent(
        new CustomEvent<AlertDraggedDetail>("ltx-chart:alert-dragged", {
          detail: {
            alertId: overlay.extendData.id,
            oldPrice: overlay.extendData.price,
            newPrice: point.value,
            // The side of the price the line now sits on decides which way it is crossed.
            lastPrice: lastClosePrice(chart),
          },
        })
      );
    }

    return true;
  },

  onClick: ({ overlay, figure }) => {
    if (overlay.extendData.isLoading) {
      return false;
    }

    if (getFigureRole(figure) === "delete-button") {
      window.dispatchEvent(
        new CustomEvent<AlertDeleteDetail>("ltx-chart:alert-delete", {
          detail: {
            alertId: overlay.extendData.id,
          },
        })
      );
      return true;
    }

    return false;
  },

  onRemoved: ({ chart, overlay }) => {
    setTradingRow(chart, overlay, null);
    dropLineLabel(chart, `${ALERT_LABEL}:${overlay.id}`);
  },

  createPointFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
    if (coordinates[0] === undefined) return [];
    const { isLoading = false } = overlay.extendData;
    const pane = lineLabelPane(bounding, yAxis);
    const line = alertLine(chart, overlay, pane);
    // The label and its delete button stay on the line, placed with the other line labels
    // (`placeLineLabel`): where another label or the legend takes their own place, they move
    // sideways along the line, and with no room on the line only the line is drawn (`labelY`
    // null). They are drawn only whole inside the pane: near the pane's top or bottom edge they
    // lie up to half their row off the line, and while the line is outside the pane they are not
    // drawn.
    const labelKey = `${ALERT_LABEL}:${overlay.id}`;
    const placed = placeLineLabel(chart, labelKey, {
      pane,
      label: line?.label ?? null,
      source: (at) => alertLine(chart, overlay, at)?.label ?? null,
    });
    if (line === null) {
      setTradingRow(chart, overlay, null);
      return [];
    }
    const offset = placed === null ? 0 : placed.box.left - line.label.row.left;
    const labelX = line.textX + offset;
    const deleteX = labelX - DELETE_BUTTON_OFFSET;
    const deleteLeft = deleteX - DELETE_BUTTON_SIZE.width / 2;
    const rowHeight = line.label.row.bottom - line.label.row.top;
    const labelY = placed?.y ?? null;
    const lineY = line.y;
    const lineLeft = Math.min(line.textX, labelX);
    const color = drawnAlertColor(overlay.extendData);
    // No line is drawn through another line's label (`drawnLineParts`).
    const lineParts = drawnLineParts(chart, labelKey, {
      y: lineY,
      left: lineLeft,
      right: pane.width,
    });
    const rowY = labelY ?? lineY;
    // The navigation buttons keep clear of the line's row, from its start or its delete button
    // to the pane's right edge, as tall as its label or button, down to its label's row.
    setTradingRow(
      chart,
      overlay,
      tradingRowBox(
        Math.min(lineLeft, deleteLeft),
        pane.width,
        (lineY + rowY) / 2,
        rowHeight + Math.abs(rowY - lineY)
      )
    );

    return [
      lineParts.length > 0 && {
        type: "line",
        zLevel: 46,
        styles: {
          color,
          style: isLoading ? "dashed" : "solid",
          dashedValue: [6, 3],
        },
        attrs: lineParts.map((part) => ({
          coordinates: [
            { x: part.left, y: lineY },
            { x: part.right, y: lineY },
          ],
        })),
      },
      labelY !== null && {
        type: "text",
        zLevel: 46,
        ignoreEvent: true,
        styles: {
          backgroundColor: color,
          color: "#ffffff",
        },
        attrs: {
          x: labelX,
          y: labelY,
          text: line.text,
          baseline: "center",
        },
      },
      labelY !== null && {
        type: "text",
        zLevel: 56,
        ignoreEvent: isLoading,
        styles: {
          color: "#ffffff",
          size: 14,
          weight: "bold",
          backgroundColor: color,
        },
        attrs: {
          x: deleteX,
          y: labelY,
          width: DELETE_BUTTON_SIZE.width,
          height: DELETE_BUTTON_SIZE.height,
          text: isLoading ? "⟳" : "✖",
          align: "center",
          baseline: "middle",
          role: "delete-button",
        },
      },
    ].filter(isTruthy);
  },

  createYAxisFigures: (params) => {
    const { chart, coordinates, bounding, overlay, yAxis } = params;
    return alertAxisLabelFigures({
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
      theme: readChartTheme(chart.getDom()),
    });
  },
});

// Every alert line draws its price label on the axis, on the row of its price.
registerPaneAxisLabel(ALERT_OVERLAY, (_alert, y) => y);
