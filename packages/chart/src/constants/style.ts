import type { DeepPartial, Styles } from "klinecharts";

/**
 * Style fragment of the legend for the style composer (`display/composeChartStyles.ts`): the
 * klinecharts canvas tooltips are off, because the DOM legend (`legend/ChartLegend.tsx`)
 * shows the symbol and indicator values and their actions, so no feature icon is drawn.
 */
export const LEGEND_STYLES: DeepPartial<Styles> = {
  candle: { tooltip: { showRule: "none" } },
  indicator: { tooltip: { showRule: "none" } },
};

const TRANSPARENT = "rgba(0, 0, 0, 0)";

/**
 * Style fragment for the style composer while the legend's eye hides the main series: the
 * candles, bars and area are drawn transparent and the main series' price marks are off.
 * The composer applies it after the chart type's own fragment, so showing the series again
 * restores that fragment.
 */
export const MAIN_SERIES_HIDDEN_STYLES: DeepPartial<Styles> = {
  candle: {
    bar: {
      upColor: TRANSPARENT,
      downColor: TRANSPARENT,
      noChangeColor: TRANSPARENT,
      upBorderColor: TRANSPARENT,
      downBorderColor: TRANSPARENT,
      noChangeBorderColor: TRANSPARENT,
      upWickColor: TRANSPARENT,
      downWickColor: TRANSPARENT,
      noChangeWickColor: TRANSPARENT,
    },
    area: {
      lineColor: TRANSPARENT,
      backgroundColor: TRANSPARENT,
      point: { show: false },
    },
    priceMark: { show: false },
  },
};
