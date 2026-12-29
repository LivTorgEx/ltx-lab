import { Checkbox, Text } from "@livtorgex/ui-kit";

import type { ChartSettings } from "../types/client/chart";

type Props = {
  /** The dialog's draft. */
  settings: ChartSettings;
  onChange: (update: (draft: ChartSettings) => ChartSettings) => void;
};

/**
 * Settings → Alerts: Alert lines (the Display row "Price alerts") and Only active alerts. The
 * dialog shows this tab only while the chart's alerts layer is mounted.
 */
export function AlertsSettingsTab({ settings, onChange }: Props) {
  return (
    <div className="flex flex-col gap-3">
      <Text as="h3" variant="label" tone="muted">
        Alerts
      </Text>
      <label className="flex items-center gap-2">
        <Checkbox
          checked={settings.display.priceAlerts}
          onChange={(event) => {
            const priceAlerts = event.currentTarget.checked;
            onChange((draft) => ({
              ...draft,
              display: { ...draft.display, priceAlerts },
            }));
          }}
        />
        <Text as="span" variant="body-sm">
          Alert lines
        </Text>
      </label>
      <label className="flex items-center gap-2">
        <Checkbox
          checked={settings.alerts.activeOnly}
          disabled={!settings.display.priceAlerts}
          onChange={(event) => {
            const activeOnly = event.currentTarget.checked;
            onChange((draft) => ({
              ...draft,
              alerts: { ...draft.alerts, activeOnly },
            }));
          }}
        />
        <Text
          as="span"
          variant="body-sm"
          tone={settings.display.priceAlerts ? "default" : "muted"}
        >
          Only active alerts
        </Text>
      </label>
    </div>
  );
}
