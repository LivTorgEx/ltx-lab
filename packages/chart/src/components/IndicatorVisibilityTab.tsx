import { DrawingVisibilityTab } from "../drawings/DrawingVisibilityTab";
import type { IntervalVisibility } from "../types/client/chart";

type Props = {
  value: IntervalVisibility;
  onChange: (visibility: IntervalVisibility) => void;
};

/**
 * The Visibility tab of an indicator's Settings dialog: the intervals it is drawn on, the rows
 * of the drawing dialog's Visibility tab (`drawings/intervalVisibility.ts` decides).
 */
export function IndicatorVisibilityTab({ value, onChange }: Props) {
  return (
    <div className="grid grid-cols-2">
      <DrawingVisibilityTab value={value} onChange={onChange} />
    </div>
  );
}
