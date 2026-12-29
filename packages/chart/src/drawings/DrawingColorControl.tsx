import { useEffect, useRef, useState, type ReactNode } from "react";
import { ColorPicker, type ColorPickerSize } from "@livtorgex/ui-kit";

import type { ChartTheme } from "../display/chartTheme";
import {
  chartColorPickerValue,
  pickedChartColor,
} from "../settings/useSettingsDraft";
import type { ChartColor } from "../types/client/color";

type Props = {
  value: ChartColor;
  /**
   * The picked colour. With `onPreview`, called once when the picker closes, with the last
   * colour picked while it was open (not at all when nothing was picked); else on every pick.
   */
  onChange: (color: ChartColor) => void;
  /**
   * Each pick while the picker is open (an opacity drag gives many): shown, not saved. The
   * host saves the colour in `onChange` when the picker closes, so one visit is one change.
   */
  onPreview?: (color: ChartColor) => void;
  /** Accessible name, for example "Line color". */
  ariaLabel: string;
  /** The chart's theme: a theme colour shows its current hex. */
  theme: ChartTheme;
  /** Toolbar look: the icon with a bar in the colour under it. Without it a swatch. */
  icon?: ReactNode;
  size?: ColorPickerSize;
  disabled?: boolean;
};

/**
 * A drawing colour: the kit colour picker (palette, hex and opacity). A theme colour shows as
 * its hex and keeps its token while only the opacity changes, so it still follows the theme.
 * With `onPreview` the picks of one visit are previewed and saved once when the picker closes
 * (or when the control goes away while it is open, as when the selection changes).
 */
export function DrawingColorControl({
  value,
  onChange,
  onPreview,
  ariaLabel,
  theme,
  icon,
  size = "sm",
  disabled = false,
}: Props) {
  /** The last colour picked while the picker is open (preview mode). */
  const [picked, setPicked] = useState<ChartColor | null>(null);
  const pending = useRef<ChartColor | null>(null);
  const changeRef = useRef(onChange);
  useEffect(() => {
    changeRef.current = onChange;
  });

  /** Saves the last pick of the visit, once. */
  const finish = () => {
    const last = pending.current;
    pending.current = null;
    setPicked(null);
    if (last !== null) {
      changeRef.current(last);
    }
  };

  // Gone while open (the selection changed): the picked colour is kept, as on a close.
  useEffect(
    () => () => {
      const last = pending.current;
      pending.current = null;
      if (last !== null) {
        changeRef.current(last);
      }
    },
    []
  );

  const shown = picked ?? value;
  return (
    <ColorPicker
      ariaLabel={ariaLabel}
      value={chartColorPickerValue(shown, theme)}
      onChange={(next) => {
        const color = pickedChartColor(shown, next, theme);
        if (onPreview === undefined) {
          onChange(color);
          return;
        }
        pending.current = color;
        setPicked(color);
        onPreview(color);
      }}
      onOpenChange={(open) => {
        if (!open) {
          finish();
        }
      }}
      icon={icon}
      size={size}
      disabled={disabled}
    />
  );
}
