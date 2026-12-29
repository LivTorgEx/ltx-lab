import { useEffect, useMemo, useState } from "react";
import { ActionMenu, Button, type ActionMenuEntry } from "@livtorgex/ui-kit";

import type { ChartSettingsTimeScale } from "../types/client/chart";
import { partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import { TimeZoneClock } from "./TimeZoneClock";
import { selectedTimeZone, timeZoneOptions } from "./timeZones";

const SECOND_MS = 1_000;
const HOUR_MS = 3_600_000;

type Props = {
  /** The settings the chosen zone is stored in. */
  chartSettingName: string;
  timeScale: Pick<ChartSettingsTimeScale, "timezone" | "hours">;
};

function currentHourStart(): number {
  return Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
}

/**
 * The start of the current hour, checked every second: an unchanged hour sets the same state,
 * so the menu renders again only when the next hour starts.
 */
function useHourStart(): number {
  const [hourStart, setHourStart] = useState(currentHourStart);
  useEffect(() => {
    const timer = window.setInterval(
      () => setHourStart(currentHourStart()),
      SECOND_MS
    );
    return () => window.clearInterval(timer);
  }, []);
  return hourStart;
}

/**
 * The clock at the right of the bottom toolbar ("10:48:31 UTC", "11:48:31 (UTC+1)") and its time
 * zone menu: UTC, then the cities as "(UTC±h) City". The choice is stored in
 * `timeScale.timezone`; `""` (the runtime zone) stays the default.
 */
export function TimeZoneMenu({ chartSettingName, timeScale }: Props) {
  const hourStart = useHourStart();
  const options = useMemo(() => timeZoneOptions(hourStart), [hourStart]);
  const selected = selectedTimeZone(timeScale.timezone, options);

  const choose = (zone: string) => {
    partialUpdateChartSettings(chartSettingName, (previous) => ({
      timeScale: { ...previous.timeScale, timezone: zone },
    }));
    notifyChartSettingsUpdated(chartSettingName);
  };

  const items: ActionMenuEntry[] = options.map(({ zone, label }) => ({
    kind: "radio",
    id: zone,
    label,
    checked: zone === selected,
    onSelect: () => choose(zone),
  }));

  return (
    <ActionMenu
      label="Time zone"
      items={items}
      align="end"
      side="top"
      size="compact"
      renderTrigger={() => (
        <Button type="button" variant="ghost" size="xs">
          <TimeZoneClock timeScale={timeScale} />
        </Button>
      )}
    />
  );
}
