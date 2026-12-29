import { useEffect, useState } from "react";

import type { ChartSettingsTimeScale } from "../types/client/chart";
import { formatChartTime } from "./dateFormats";
import { clockZoneLabel, effectiveTimeZone, zonedDateTime } from "./timeZones";

const SECOND_MS = 1_000;

type Props = {
  timeScale: Pick<ChartSettingsTimeScale, "timezone" | "hours">;
};

/** Now, again every second. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), SECOND_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/**
 * The text of the bottom toolbar clock ("10:48:31 UTC", "11:48:31 (UTC+1)"). It renders again
 * every second on its own, so the time zone menu around it does not.
 */
export function TimeZoneClock({ timeScale }: Props) {
  const now = useNow();
  return (
    <>
      {`${formatChartTime(
        zonedDateTime(now, effectiveTimeZone(timeScale.timezone)),
        timeScale.hours,
        true
      )} ${clockZoneLabel(timeScale.timezone, now)}`}
    </>
  );
}
