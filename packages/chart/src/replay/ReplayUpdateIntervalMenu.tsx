import {
  Button,
  DropdownMenu,
  type ButtonSize,
  type DropdownMenuOption,
} from "@livtorgex/ui-kit";

import {
  intervalLabel,
  intervalMenuLabel,
} from "../components/intervalMenuOptions";
import { useReplaySession } from "./replayContext";
import { replayUpdateInterval } from "./replayState";

/** The menu value of "Same as chart"; the other values are the intervals' seconds. */
const SAME_AS_CHART = "same_as_chart";

const SAME_AS_CHART_LABEL = "Same as chart";

function updateIntervalValue(updateInterval: number | null): string {
  return updateInterval === null ? SAME_AS_CHART : String(updateInterval);
}

type Props = {
  size: ButtonSize;
};

/**
 * Update interval (TradingView Bar replay help): "Same as chart" steps by chart bars; a smaller
 * interval that divides the chart interval steps by its bars, the chart bar forming from them.
 * A backtest replay, or a chart interval nothing smaller divides, has "Same as chart" only.
 */
export function ReplayUpdateIntervalMenu({ size }: Props) {
  const session = useReplaySession();
  if (session === null || session.state.status === "off") {
    return null;
  }
  const updateInterval = replayUpdateInterval(session.state);
  const options: DropdownMenuOption<string>[] = [
    { value: SAME_AS_CHART, label: SAME_AS_CHART_LABEL },
    ...session.updateIntervals.map((seconds) => ({
      value: String(seconds),
      label: intervalMenuLabel(seconds),
    })),
  ];
  const text =
    updateInterval === null
      ? SAME_AS_CHART_LABEL
      : intervalLabel(updateInterval);
  const label = `Update interval ${
    updateInterval === null
      ? SAME_AS_CHART_LABEL
      : intervalMenuLabel(updateInterval)
  }`;

  return (
    <DropdownMenu
      value={updateIntervalValue(updateInterval)}
      options={options}
      onValueChange={(value) =>
        session.setUpdateInterval(
          value === SAME_AS_CHART ? null : Number(value)
        )
      }
      menuLabel="Update interval"
      size="compact"
      renderTrigger={({ open }) => (
        <Button
          type="button"
          variant="ghost"
          size={size}
          aria-label={label}
          title={label}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={session.updateIntervals.length === 0}
        >
          {text}
        </Button>
      )}
    />
  );
}
