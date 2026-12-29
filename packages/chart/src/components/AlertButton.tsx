import { AlarmClock } from "lucide-react";
import { Button, Icon, type ButtonSize } from "@livtorgex/ui-kit";

import { shortcutText } from "../constants/shortcuts";
import { useChart } from "../context/chart";
import type { KLineChartAlertRequest } from "../types/client/dataAdapter";
import { lastClosePrice } from "../utils/lastClosePrice";
import { useApplePlatform } from "./useChartHotkeys";

type Props = {
  /** Exact key of the chart's symbol. */
  symbolKey: string;
  /** The app creates the alert and shows its own messages. */
  onCreateAlert: (request: KLineChartAlertRequest) => void;
  /** Icon only (compact charts). */
  compact?: boolean;
  size?: ButtonSize;
};

/**
 * Create alert (Alt+A) of the top toolbar: asks the app for an alert at the last close. It
 * opens nothing itself; the app shows its own dialog and messages.
 */
export function AlertButton({
  symbolKey,
  onCreateAlert,
  compact = false,
  size = "sm",
}: Props) {
  const chart = useChart();
  const apple = useApplePlatform();
  const shortcut = shortcutText("create_alert", apple);
  const title =
    shortcut === undefined ? "Create alert" : `Create alert (${shortcut})`;

  const createAlert = () => {
    const price = lastClosePrice(chart);
    if (price !== null) {
      onCreateAlert({ symbolKey, price, source: "toolbar", lastPrice: price });
    }
  };

  return (
    <Button
      type="button"
      variant={compact ? "icon-ghost" : "ghost"}
      size={size}
      disabled={chart === null}
      aria-label="Create alert"
      title={title}
      onClick={createAlert}
    >
      <Icon icon={AlarmClock} size="sm" tone="current" />
      {compact ? null : "Alert"}
    </Button>
  );
}
