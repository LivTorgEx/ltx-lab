import type { ChartTheme } from "../display/chartTheme";
import { DrawingStyleTab } from "../drawings/DrawingStyleTab";
import {
  indicatorStyleFields,
  indicatorStyleOfValues,
  indicatorStyleValues,
  type IndicatorStyleFigure,
} from "../indicators/indicatorSettings";
import type { PnlSeriesSettings } from "../indicators/pnlSeries";
import type { IndicatorFigureStyles } from "../types/client/chart";
import { PnlSeriesLineInputs } from "./PnlSeriesLineInputs";

type Props =
  | {
      /** A stored indicator: one row per line, bar or circle it draws. */
      kind: "figures";
      figures: readonly IndicatorStyleFigure[];
      style: IndicatorFigureStyles;
      onChange: (style: IndicatorFigureStyles) => void;
      theme: ChartTheme;
      /** Whole-value replacements so far (Reset settings). */
      revision: number;
    }
  | {
      /** A PnL series ("Backtest PnL" or "Bot PnL"): the checkbox of each of its lines. */
      kind: "pnl_lines";
      settings: PnlSeriesSettings;
      onChange: (settings: PnlSeriesSettings) => void;
    };

/**
 * The Style tab of an indicator's Settings dialog. A stored indicator shows each figure's
 * checkbox and colour, and a line's width and line style, with the drawing dialog's field
 * controls; a PnL series shows its line checkboxes.
 */
export function IndicatorStyleTab(props: Props) {
  switch (props.kind) {
    case "figures": {
      const { figures, style, onChange, theme, revision } = props;
      return (
        <DrawingStyleTab
          fields={indicatorStyleFields(figures)}
          values={indicatorStyleValues(figures, style)}
          onChange={(values) =>
            onChange(indicatorStyleOfValues(figures, values, style))
          }
          theme={theme}
          revision={revision}
        />
      );
    }
    case "pnl_lines":
      return (
        <PnlSeriesLineInputs value={props.settings} onChange={props.onChange} />
      );
  }
}
