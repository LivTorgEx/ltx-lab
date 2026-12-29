import { Checkbox, Slider, Text } from "@livtorgex/ui-kit";

import type { ChartTheme } from "../display/chartTheme";
import type { ChartColor } from "../types/client/color";
import { DrawingColorControl } from "./DrawingColorControl";

/** A change of a fill: the parts that changed. */
export type DrawingFillPatch = {
  visible?: boolean;
  color?: ChartColor;
  /** 0 (transparent) to 1. */
  opacity?: number;
};

type Props = {
  label: string;
  visible: boolean;
  /** The fill's colour; `null` for a fill coloured by the levels. */
  color: ChartColor | null;
  /** The opacity of a fill coloured by the levels (0 to 1); `null` for a coloured fill. */
  opacity: number | null;
  theme: ChartTheme;
  disabled?: boolean;
  onChange: (patch: DrawingFillPatch) => void;
};

/**
 * A background row of the Style tab (two cells of the field grid): the checkbox and label,
 * then the colour (its opacity is the transparency), or the opacity of a fill whose colours
 * come from the levels.
 */
export function DrawingFillField({
  label,
  visible,
  color,
  opacity,
  theme,
  disabled = false,
  onChange,
}: Props) {
  const off = disabled || !visible;

  return (
    <>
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
        {opacity === null ? null : (
          <div className="w-56">
            <Slider
              aria-label={`${label} opacity`}
              min={0}
              max={100}
              step={1}
              value={Math.round(opacity * 100)}
              disabled={off}
              valueInput
              valueSuffix="%"
              onChange={(event) => {
                const percent = Number(event.target.value);
                if (Number.isFinite(percent)) {
                  onChange({
                    opacity: Math.min(100, Math.max(0, percent)) / 100,
                  });
                }
              }}
            />
          </div>
        )}
      </div>
    </>
  );
}
