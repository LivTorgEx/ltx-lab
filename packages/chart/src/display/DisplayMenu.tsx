import { ChevronDown, Layers } from "lucide-react";
import { ActionMenu, Button, Icon, type ButtonSize } from "@livtorgex/ui-kit";

import { useChartSettings } from "../context/chartSettings";
import { partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import { useDisplayItem, useDisplayRows } from "./displayItemsContext";
import {
  displayMenuEntries,
  type DisplaySettingsWrite,
} from "./displayMenuEntries";

type Props = {
  /** Settings name of the chart (`chartSettingName`). */
  name: string;
  /** A narrow chart: the button shows its icon only. */
  compact?: boolean;
  size?: ButtonSize;
};

/**
 * The exchange-style Display menu of the top toolbar (next to Indicators): one checkbox or
 * radio row per thing the chart's mounted layers draw (orders, positions, their lines and
 * labels, order book lines, price alerts, countdown, Y-axis, high and low marks), in sections.
 * A row shows only while its layer is mounted; a row that cannot be used now is disabled with
 * the reason. The menu stays open while rows are switched. Without a row the button is not
 * rendered.
 */
export function DisplayMenu({ name, compact = false, size = "sm" }: Props) {
  const settings = useChartSettings();
  // The in-pane high and low marks belong to the main series, which every chart draws.
  useDisplayItem("high_low_marks");
  const rows = useDisplayRows(settings);

  if (rows.length === 0) {
    return null;
  }

  function write(change: DisplaySettingsWrite) {
    partialUpdateChartSettings(name, change);
    notifyChartSettingsUpdated(name);
  }

  return (
    <ActionMenu
      items={displayMenuEntries(rows, write)}
      label="Display"
      align="start"
      size="compact"
      renderTrigger={({ open }) => (
        <Button
          type="button"
          variant="ghost"
          size={size}
          aria-expanded={open}
          {...(compact ? { "aria-label": "Display", title: "Display" } : {})}
        >
          {compact ? (
            <Icon icon={Layers} size="sm" tone="current" />
          ) : (
            <>
              Display
              <Icon icon={ChevronDown} size="sm" tone="current" />
            </>
          )}
        </Button>
      )}
    />
  );
}
