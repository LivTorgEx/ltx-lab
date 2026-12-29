import { Checkbox, Text } from "@livtorgex/ui-kit";

import type { ChartTheme } from "../display/chartTheme";
import type { ChartColor } from "../types/client/color";
import { DrawingColorControl } from "./DrawingColorControl";
import { DrawingLineStyleMenu } from "./DrawingLineStyleMenu";
import { DrawingLineWidthMenu } from "./DrawingLineWidthMenu";
import type { DrawingLineStyle } from "./types";

/** A change of a line: the parts that changed. */
export type DrawingStrokePatch = {
  color?: ChartColor;
  width?: number;
  style?: DrawingLineStyle;
  visible?: boolean;
};

type Props = {
  label: string;
  /** `null`: the line takes its colours elsewhere (the levels' lines). */
  color: ChartColor | null;
  width: number;
  style: DrawingLineStyle;
  /** `null`: the line is always drawn (no checkbox). */
  visible: boolean | null;
  theme: ChartTheme;
  disabled?: boolean;
  onChange: (patch: DrawingStrokePatch) => void;
};

/**
 * A line row of the Style tab (two cells of the field grid): the label, with a checkbox for a
 * line that can be hidden, then its colour, width and style.
 */
export function DrawingStrokeField({
  label,
  color,
  width,
  style,
  visible,
  theme,
  disabled = false,
  onChange,
}: Props) {
  const off = disabled || visible === false;

  return (
    <>
      {visible === null ? (
        <Text as="span" variant="body-sm">
          {label}
        </Text>
      ) : (
        <label className="flex items-center gap-2">
          <Checkbox
            checked={visible}
            disabled={disabled}
            onChange={(event) =>
              onChange({ visible: event.currentTarget.checked })
            }
          />
          <Text as="span" variant="body-sm">
            {label}
          </Text>
        </label>
      )}
      <div className="flex items-center gap-2">
        {color === null ? null : (
          <DrawingColorControl
            ariaLabel={`${label} color`}
            value={color}
            theme={theme}
            disabled={off}
            onChange={(next) => onChange({ color: next })}
          />
        )}
        <DrawingLineWidthMenu
          appearance="field"
          size="xs"
          value={width}
          disabled={off}
          onChange={(next) => onChange({ width: next })}
        />
        <DrawingLineStyleMenu
          appearance="field"
          size="xs"
          value={style}
          disabled={off}
          onChange={(next) => onChange({ style: next })}
        />
      </div>
    </>
  );
}
