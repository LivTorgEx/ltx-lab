import { ChevronDown, Minus } from "lucide-react";
import {
  Button,
  DropdownMenu,
  Icon,
  type ButtonSize,
  type DropdownMenuOption,
} from "@livtorgex/ui-kit";

import { drawingLineDash } from "./drawingStyles";
import type { DrawingLineStyle } from "./types";

type Props = {
  value: DrawingLineStyle;
  onChange: (style: DrawingLineStyle) => void;
  /** `toolbar`: an icon button (floating toolbar); `field`: a field button (dialog). */
  appearance: "toolbar" | "field";
  size?: ButtonSize;
  disabled?: boolean;
};

/** The Line style menu in TradingView's order (TradingView docs, partly unverified). */
const LINE_STYLES: readonly DrawingLineStyle[] = ["solid", "dashed", "dotted"];

export const LINE_STYLE_LABELS: Readonly<Record<DrawingLineStyle, string>> = {
  solid: "Solid",
  dashed: "Dashed",
  dotted: "Dotted",
};

/** The icon's line width (its 24-unit view box), so the sample's dashes match the chart's. */
const SAMPLE_WIDTH = 2;

function styleSample(style: DrawingLineStyle) {
  const dash = drawingLineDash(style, SAMPLE_WIDTH);
  return (
    <Icon
      icon={Minus}
      size="sm"
      tone="current"
      strokeLinecap="butt"
      strokeDasharray={dash.length === 0 ? undefined : dash.join(" ")}
    />
  );
}

const STYLE_OPTIONS: readonly DropdownMenuOption<string>[] = LINE_STYLES.map(
  (style) => ({
    value: style,
    label: (
      <span className="flex items-center gap-2">
        {styleSample(style)}
        {LINE_STYLE_LABELS[style]}
      </span>
    ),
  })
);

/** Line style of a drawing: solid, dashed or dotted, each shown as a sample line. */
export function DrawingLineStyleMenu({
  value,
  onChange,
  appearance,
  size = "sm",
  disabled = false,
}: Props) {
  const label = `Line style: ${LINE_STYLE_LABELS[value]}`;

  return (
    <DropdownMenu
      value={value}
      options={STYLE_OPTIONS}
      menuLabel="Line style"
      onValueChange={(picked) => {
        const style = LINE_STYLES.find((entry) => entry === picked);
        if (style !== undefined) {
          onChange(style);
        }
      }}
      renderTrigger={() =>
        appearance === "toolbar" ? (
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label={label}
            title="Line style"
            disabled={disabled}
          >
            {styleSample(value)}
          </Button>
        ) : (
          <Button
            type="button"
            variant="field"
            size={size}
            aria-label={label}
            disabled={disabled}
          >
            {styleSample(value)}
            <Icon icon={ChevronDown} size="xs" tone="current" />
          </Button>
        )
      }
    />
  );
}
