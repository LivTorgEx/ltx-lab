import { ChartLine } from "lucide-react";
import { Button, Icon, type ButtonSize } from "@livtorgex/ui-kit";

import { shortcutText } from "../constants/shortcuts";
import { useApplePlatform } from "./useChartHotkeys";

type Props = {
  /** Opens the Indicators dialog. */
  onOpen: () => void;
  /** The dialog is open. */
  open: boolean;
  /** Icon only (compact charts). */
  compact?: boolean;
  disabled?: boolean;
  size?: ButtonSize;
};

/** The Indicators button of the top toolbar ("/"): opens "Indicators, metrics, and strategies". */
export function IndicatorsButton({
  onOpen,
  open,
  compact = false,
  disabled = false,
  size = "sm",
}: Props) {
  const apple = useApplePlatform();
  const shortcut = shortcutText("indicators", apple);
  const title =
    shortcut === undefined
      ? "Indicators, metrics, and strategies"
      : `Indicators, metrics, and strategies (${shortcut})`;

  return (
    <Button
      type="button"
      variant={compact ? "icon-ghost" : "ghost"}
      size={size}
      disabled={disabled}
      aria-label="Indicators"
      aria-haspopup="dialog"
      aria-expanded={open}
      title={title}
      onClick={onOpen}
    >
      <Icon icon={ChartLine} size="sm" tone="current" />
      {compact ? null : "Indicators"}
    </Button>
  );
}
