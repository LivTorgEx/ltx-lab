import type { ChartTheme } from "../display/chartTheme";
import { DrawingInputsTab } from "../drawings/DrawingInputsTab";
import {
  indicatorInputCalcParams,
  indicatorInputFields,
  indicatorInputValues,
  type IndicatorInput,
} from "../indicators/indicatorInputs";

type Props = {
  /** The named inputs of the indicator (`indicators/indicatorInputs.ts`). */
  inputs: readonly IndicatorInput[];
  calcParams: readonly number[];
  onChange: (calcParams: number[]) => void;
  theme: ChartTheme;
  /** Whole-value replacements so far (Reset settings): typed inputs start again on a change. */
  revision: number;
};

/**
 * The Inputs tab of an indicator's Settings dialog: its calc params under their input names
 * (numbers, selects and checkboxes) by section, with the drawing dialog's field controls.
 */
export function IndicatorInputsTab({
  inputs,
  calcParams,
  onChange,
  theme,
  revision,
}: Props) {
  return (
    <DrawingInputsTab
      fields={indicatorInputFields(inputs)}
      values={indicatorInputValues(inputs, calcParams)}
      onChange={(values) =>
        onChange(indicatorInputCalcParams(inputs, values, calcParams))
      }
      theme={theme}
      revision={revision}
    />
  );
}
