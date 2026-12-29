import { Checkbox, Slider, Text } from "@livtorgex/ui-kit";

import type { IntervalVisibility } from "../types/client/chart";
import { INTERVAL_UNIT_LIMITS } from "./drawingSettings";
import type { IntervalUnit } from "./intervalVisibility";

type Props = {
  value: IntervalVisibility;
  onChange: (visibility: IntervalVisibility) => void;
  disabled?: boolean;
};

/**
 * The rows in TradingView's order, with their names (TradingView docs, partly unverified).
 * The chart has no tick, seconds or range intervals, so it has no rows for them.
 */
const ROWS: readonly { key: IntervalUnit; label: string }[] = [
  { key: "minutes", label: "Minutes" },
  { key: "hours", label: "Hours" },
  { key: "days", label: "Days" },
  { key: "weeks", label: "Weeks" },
  { key: "months", label: "Months" },
];

/**
 * The Visibility tab (the whole width of the field grid): one row per unit (minutes to
 * months) with its checkbox and the from–to counts it is drawn on (slider and numeric
 * fields). A drawing's and an indicator's Settings dialog share it. Below `sm`, where the
 * dialog is full screen, the label column is only as wide as its labels (at most its 8rem), so
 * each range slider keeps the room for its track between the two fields.
 */
export function DrawingVisibilityTab({
  value,
  onChange,
  disabled = false,
}: Props) {
  return (
    <div className="col-span-2 grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] items-center gap-x-4 gap-y-3 max-sm:grid-cols-[fit-content(8rem)_minmax(0,1fr)]">
      {ROWS.map((row) => {
        const range = value[row.key];
        return [
          <label key={`${row.key}-label`} className="flex items-center gap-2">
            <Checkbox
              checked={range.enabled}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  ...value,
                  [row.key]: {
                    ...range,
                    enabled: event.currentTarget.checked,
                  },
                })
              }
            />
            <Text as="span" variant="body-sm">
              {row.label}
            </Text>
          </label>,
          <Slider
            key={row.key}
            range
            aria-label={row.label}
            min={1}
            max={INTERVAL_UNIT_LIMITS[row.key]}
            step={1}
            value={[range.from, range.to]}
            disabled={disabled || !range.enabled}
            valueInput
            onValueChange={([from, to]) =>
              onChange({
                ...value,
                [row.key]: { ...range, from, to },
              })
            }
          />,
        ];
      })}
    </div>
  );
}
