import { registerOverlay, utils, type OverlayFigure } from "klinecharts";

import {
  PRICE_LABEL_PADDING,
  PRICE_LABEL_TEXT_SIZE,
  priceLabelBox,
  type PriceLabelPlace,
} from "../display/priceScaleLabels";
import {
  tradingLineLayout,
  type TradingLineOptions,
} from "../position/tradingLabels";

/** Name of the price level overlay: a price-axis label and an optional line across the pane. */
export const PRICE_LEVEL_OVERLAY = "priceLevel";

/**
 * The name tag of a price level's line in the pane ("Liq. price"), placed as the order and
 * position labels are (Display Label alignment), so the line is not mistaken for them.
 */
export type PriceLevelName = {
  text: string;
  lines: TradingLineOptions;
};

/** What one price level draws (`overlay.extendData`). */
export type PriceLevelExtendData = {
  /** Text of the axis label. */
  text: string;
  /** Colour of the line and of the label's background. */
  color: string;
  /** Colour of the label's text. */
  textColor: string;
  fontFamily: string;
  /** Draw the label. */
  label: boolean;
  /** Where the label is drawn: on the axis, or in the pane against it. */
  labelPlace: PriceLabelPlace;
  /**
   * The label on the axis is at least as wide as the axis, so no tick label on its rows shows
   * next to it: a text narrower than the tick label behind it (an indicator's name, or a price
   * in a narrower font than the tick's) leaves the tick's end uncovered otherwise.
   */
  labelAcrossAxis: boolean;
  /** Draw the dashed line across the pane. */
  line: boolean;
  /** Pixels the label sits below (+) or above (−) its price, so labels do not overlap. */
  labelOffset: number;
  /** The name tag on the line in the pane; `null` for none. */
  name: PriceLevelName | null;
};

/**
 * A label box of `data` with `text`: the text starts at `x` on the `align` side and is centred
 * on `y`. The box is at least `minWidth` wide (`priceLabelBox`).
 */
function labelFigure(
  data: PriceLevelExtendData,
  text: string,
  x: number,
  y: number,
  align: "left" | "right",
  minWidth: number = 0
): OverlayFigure {
  const box = priceLabelBox(
    utils.calcTextWidth(text, PRICE_LABEL_TEXT_SIZE, "normal", data.fontFamily),
    minWidth,
    align
  );
  return {
    type: "text",
    ignoreEvent: true,
    attrs: { x, y, text, align, baseline: "middle", width: box.width },
    styles: {
      style: "fill",
      color: data.textColor,
      backgroundColor: data.color,
      size: PRICE_LABEL_TEXT_SIZE,
      family: data.fontFamily,
      weight: "normal",
      paddingLeft: box.paddingLeft,
      paddingRight: box.paddingRight,
      paddingTop: PRICE_LABEL_PADDING,
      paddingBottom: PRICE_LABEL_PADDING,
      borderRadius: 2,
      borderSize: 0,
    },
  };
}

/**
 * One price level: previous day close, high and low, bid and ask, an indicator's
 * name, and the liquidation and breakeven lines of the trading layers. It is locked and takes
 * no events. The point is `{ value }` only: the line spans the pane and the label sits on the
 * axis, whatever bar is in view; a label with `labelAcrossAxis` spans the whole axis, so no
 * tick label shows next to it. A `beside_axis` label sits in the pane against the axis
 * instead, at the pixel klinecharts gives its indicator value label, so it ends where that
 * label starts. A level with a `name` also tags its line in the pane with it, where the order
 * and position labels sit.
 */
registerOverlay<PriceLevelExtendData>({
  name: PRICE_LEVEL_OVERLAY,
  totalStep: 2,
  lock: true,
  zLevel: 10,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ coordinates, bounding, overlay, yAxis }) => {
    const data = overlay.extendData;
    const point = coordinates[0];
    if (point === undefined) {
      return [];
    }
    const figures: OverlayFigure[] = [];
    if (data.line) {
      figures.push({
        type: "line",
        ignoreEvent: true,
        attrs: {
          coordinates: [
            { x: 0, y: point.y },
            { x: bounding.width, y: point.y },
          ],
        },
        styles: {
          style: "dashed",
          dashedValue: [4, 4],
          size: 1,
          color: data.color,
        },
      });
    }
    if (data.name !== null) {
      const { text, lines } = data.name;
      const width =
        utils.calcTextWidth(
          text,
          PRICE_LABEL_TEXT_SIZE,
          "normal",
          data.fontFamily
        ) +
        2 * PRICE_LABEL_PADDING;
      const layout = tradingLineLayout(bounding.width, width, lines);
      figures.push(labelFigure(data, text, layout.labelX, point.y, "left"));
    }
    if (data.label && data.labelPlace === "beside_axis") {
      // klinecharts' value label: `convertToNicePixel` of the value, drawn from the axis edge
      // that meets the pane (`IndicatorLastValueView`).
      const value = overlay.points[0]?.value;
      const y =
        yAxis === null || value === undefined
          ? point.y
          : yAxis.convertToNicePixel(value);
      const fromZero = yAxis?.isFromZero() ?? true;
      figures.push(
        labelFigure(
          data,
          data.text,
          fromZero ? bounding.width : 0,
          y + data.labelOffset,
          fromZero ? "right" : "left"
        )
      );
    }
    return figures;
  },
  createYAxisFigures: ({ coordinates, bounding, overlay, yAxis }) => {
    const data = overlay.extendData;
    const point = coordinates[0];
    if (!data.label || data.labelPlace !== "axis" || point === undefined) {
      return [];
    }
    // An axis on the left draws from its right edge (towards the pane), as klinecharts' labels.
    // A label across the axis covers every tick label on its rows (they all sit inside the axis).
    const fromZero = yAxis?.isFromZero() ?? true;
    return [
      labelFigure(
        data,
        data.text,
        fromZero ? 0 : bounding.width,
        point.y + data.labelOffset,
        fromZero ? "left" : "right",
        data.labelAcrossAxis ? bounding.width : 0
      ),
    ];
  },
});
