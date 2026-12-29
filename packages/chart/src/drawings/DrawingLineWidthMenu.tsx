import { ChevronDown, Minus } from "lucide-react";
import {
  Button,
  DropdownMenu,
  Icon,
  type ButtonSize,
  type DropdownMenuOption,
} from "@livtorgex/ui-kit";

type Props = {
  /** Width (px). */
  value: number;
  onChange: (width: number) => void;
  /** `toolbar`: an icon button (floating toolbar); `field`: a field button (dialog). */
  appearance: "toolbar" | "field";
  size?: ButtonSize;
  disabled?: boolean;
};

/** The widths of the Line width menu (px; TradingView docs, partly unverified). */
const LINE_WIDTHS: readonly number[] = [1, 2, 3, 4];

function widthSample(width: number) {
  return <Icon icon={Minus} size="sm" tone="current" strokeWidth={width} />;
}

function widthOption(width: number): DropdownMenuOption<string> {
  return {
    value: String(width),
    label: (
      <span className="flex items-center gap-2">
        {widthSample(width)}
        {`${width}px`}
      </span>
    ),
  };
}

/**
 * Line width of a drawing: 1 to 4 px, each shown as a line of that width. A stored width that
 * is not in the list (an older drawing) is listed too.
 */
export function DrawingLineWidthMenu({
  value,
  onChange,
  appearance,
  size = "sm",
  disabled = false,
}: Props) {
  const widths = LINE_WIDTHS.includes(value)
    ? LINE_WIDTHS
    : [...LINE_WIDTHS, value].sort((left, right) => left - right);
  const label = `Line width: ${value}px`;

  return (
    <DropdownMenu
      value={String(value)}
      options={widths.map(widthOption)}
      menuLabel="Line width"
      onValueChange={(picked) => {
        const width = widths.find((entry) => String(entry) === picked);
        if (width !== undefined) {
          onChange(width);
        }
      }}
      renderTrigger={() =>
        appearance === "toolbar" ? (
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label={label}
            title="Line width"
            disabled={disabled}
          >
            {widthSample(value)}
          </Button>
        ) : (
          <Button
            type="button"
            variant="field"
            size={size}
            aria-label={label}
            disabled={disabled}
          >
            {widthSample(value)}
            <Icon icon={ChevronDown} size="xs" tone="current" />
          </Button>
        )
      }
    />
  );
}
