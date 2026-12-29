import { ChevronDown } from "lucide-react";
import {
  Button,
  DropdownMenu,
  Icon,
  type ButtonSize,
  type DropdownMenuOption,
} from "@livtorgex/ui-kit";

type Props = {
  /** Font size (px). */
  value: number;
  onChange: (size: number) => void;
  /** `toolbar`: a ghost button (floating toolbar); `field`: a field button (dialog). */
  appearance: "toolbar" | "field";
  size?: ButtonSize;
  disabled?: boolean;
};

/** The font sizes of TradingView's drawing text (px, unverified). */
const FONT_SIZES: readonly number[] = [10, 11, 12, 14, 16, 20, 24, 28, 32, 40];

/** Font size of a drawing's text. A stored size that is not in the list is listed too. */
export function DrawingFontSizeMenu({
  value,
  onChange,
  appearance,
  size = "sm",
  disabled = false,
}: Props) {
  const sizes = FONT_SIZES.includes(value)
    ? FONT_SIZES
    : [...FONT_SIZES, value].sort((left, right) => left - right);
  const options: DropdownMenuOption<string>[] = sizes.map((entry) => ({
    value: String(entry),
    label: String(entry),
  }));

  return (
    <DropdownMenu
      value={String(value)}
      options={options}
      menuLabel="Font size"
      onValueChange={(picked) => {
        const chosen = sizes.find((entry) => String(entry) === picked);
        if (chosen !== undefined) {
          onChange(chosen);
        }
      }}
      renderTrigger={() => (
        <Button
          type="button"
          variant={appearance === "toolbar" ? "ghost" : "field"}
          size={size}
          aria-label={`Font size: ${value}`}
          title="Font size"
          disabled={disabled}
        >
          {String(value)}
          <Icon icon={ChevronDown} size="xs" tone="current" />
        </Button>
      )}
    />
  );
}
