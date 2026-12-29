import { Camera } from "lucide-react";
import { ActionMenu, Button, Icon, type ButtonSize } from "@livtorgex/ui-kit";

import type { ChartScreenshotOutcome } from "../types/client/screenshot";
import { useChartScreenshot } from "./useChartScreenshot";

type Props = {
  /** Keyboard shortcuts of this chart are on (the active chart, `useActiveChart`). */
  hotkeysEnabled: boolean;
  size?: ButtonSize;
  /**
   * Receives what a download, copy or new tab did, for the consumer's own notifications; the
   * chart shows none.
   */
  onScreenshot?: (outcome: ChartScreenshotOutcome) => void;
};

/**
 * Take a snapshot (camera) of a chart, as TradingView's "Chart snapshot" menu: Download image
 * (Ctrl+Alt+S), Copy image (Ctrl+Shift+S, only where the browser can copy images) and Open in
 * new tab (`useChartScreenshot`). The trading overlays are left out while Display "Orders and
 * positions on screenshots" is off; that Display row is offered while the chart draws orders
 * or positions. Each outcome goes to `onScreenshot`; the chart shows no notification of its
 * own.
 */
export function ScreenshotMenu({
  hotkeysEnabled,
  size = "sm",
  onScreenshot,
}: Props) {
  const { items, available } = useChartScreenshot({
    hotkeysEnabled,
    displayRow: true,
    ...(onScreenshot === undefined ? {} : { onScreenshot }),
  });

  return (
    <ActionMenu
      items={items}
      label="Chart snapshot"
      size="compact"
      renderTrigger={() => (
        <Button
          type="button"
          variant="icon-ghost"
          size={size}
          aria-label="Take a snapshot"
          title="Take a snapshot"
          disabled={!available}
        >
          <Icon icon={Camera} size="sm" tone="current" />
        </Button>
      )}
    />
  );
}
