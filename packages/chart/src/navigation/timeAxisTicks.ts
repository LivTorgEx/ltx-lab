import {
  utils,
  type AxisTick,
  type AxisTickTextStyle,
  type Chart,
} from "klinecharts";

/** What a time-axis label's width depends on of the axis' tick text style. */
export type TimeTickFont = Pick<
  AxisTickTextStyle,
  "size" | "weight" | "family"
>;

/** The width of a time-axis label's text in the axis' tick font. */
export type TimeTickMeasure = (text: string, font: TimeTickFont) => number;

/** Text widths measured on a canvas, as the library's text figure measures them. */
const canvasTickMeasure: TimeTickMeasure = (text, { size, weight, family }) =>
  utils.calcTextWidth(text, size, weight, family);

/**
 * `ticks` with the label of every tick that does not fit whole on a time axis `axisWidth` wide
 * left out (its text emptied). klinecharts centres each label on its tick, so the axis cut a
 * label near either end (a year label next to the price axis showed "202"). A tick whose label
 * is left out stays, so its vertical grid line keeps its place; the label shows again once a
 * scroll or zoom gives it room. `width` gives a label's text width.
 */
export function wholeTimeTicks(
  ticks: readonly AxisTick[],
  axisWidth: number,
  width: (text: string) => number
): AxisTick[] {
  return ticks.map((tick) => {
    if (tick.text === "") {
      return tick;
    }
    const half = width(tick.text) / 2;
    return tick.coord - half >= 0 && tick.coord + half <= axisWidth
      ? tick
      : { ...tick, text: "" };
  });
}

/** What `keepTimeAxisLabelsWhole` uses of a chart (a klinecharts `Chart` is one). */
export type TimeAxisChart = Pick<Chart, "overrideXAxis"> & {
  getStyles: () => { xAxis: { tickText: TimeTickFont } };
};

/**
 * Every label of `chart`'s time axis shows whole or not at all (`wholeTimeTicks`), measured in
 * the axis' tick font of the moment, so a style change applies at the next tick build. klinecharts'
 * time axis has no option that moves a label inside without moving its tick and grid line.
 * Called once, when the chart is created.
 */
export function keepTimeAxisLabelsWhole(
  chart: TimeAxisChart,
  measure: TimeTickMeasure = canvasTickMeasure
): void {
  chart.overrideXAxis({
    createTicks: ({ bounding, defaultTicks }) => {
      const font = chart.getStyles().xAxis.tickText;
      return wholeTimeTicks(defaultTicks, bounding.width, (text) =>
        measure(text, font)
      );
    },
  });
}
