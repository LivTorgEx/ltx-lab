import { Checkbox, Text } from "@livtorgex/ui-kit";

import {
  BACKTEST_PNL_LINES,
  BACKTEST_PNL_LINE_LABELS,
  type PnlSeriesSettings,
} from "../indicators/pnlSeries";

type Props = {
  value: PnlSeriesSettings;
  onChange: (value: PnlSeriesSettings) => void;
};

/**
 * The lines of a PnL series indicator ("Backtest PnL" or a "Bot PnL" line) in the indicator
 * settings dialog (TradingView's Style tab visibility): one checkbox per line, checked when
 * the indicator draws it.
 */
export function PnlSeriesLineInputs({ value, onChange }: Props) {
  return (
    <div className="space-y-2">
      {BACKTEST_PNL_LINES.map((line) => (
        <label key={line} className="flex items-center gap-2">
          <Checkbox
            checked={!value.hidden.includes(line)}
            onChange={(event) => {
              const shown = event.currentTarget.checked;
              onChange({
                hidden: BACKTEST_PNL_LINES.filter((item) =>
                  item === line ? !shown : value.hidden.includes(item)
                ),
              });
            }}
          />
          <Text as="span" variant="body-sm">
            {BACKTEST_PNL_LINE_LABELS[line]}
          </Text>
        </label>
      ))}
    </div>
  );
}
