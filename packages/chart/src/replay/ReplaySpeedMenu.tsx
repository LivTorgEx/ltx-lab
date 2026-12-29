import {
  Button,
  DropdownMenu,
  type ButtonSize,
  type DropdownMenuOption,
} from "@livtorgex/ui-kit";

import { useReplaySession } from "./replayContext";
import {
  REPLAY_SPEEDS,
  replaySpeed,
  replaySpeedFromValue,
  replaySpeedLabel,
  replaySpeedValue,
  type ReplaySpeedValue,
} from "./replayState";

const SPEED_OPTIONS: readonly DropdownMenuOption<ReplaySpeedValue>[] =
  REPLAY_SPEEDS.map((speed) => ({
    value: replaySpeedValue(speed),
    label: replaySpeedLabel(speed),
  }));

type Props = {
  size: ButtonSize;
};

/**
 * Replay speed (unverified): 10x, 7x, 5x, 3x, 1x, 0.5x, 0.3x or 0.1x (1x: one update per
 * second).
 */
export function ReplaySpeedMenu({ size }: Props) {
  const session = useReplaySession();
  if (session === null || session.state.status === "off") {
    return null;
  }
  const speed = replaySpeed(session.state);
  const text = replaySpeedLabel(speed);
  const label = `Replay speed ${text}`;

  return (
    <DropdownMenu
      value={replaySpeedValue(speed)}
      options={SPEED_OPTIONS}
      onValueChange={(value) => session.setSpeed(replaySpeedFromValue(value))}
      menuLabel="Replay speed"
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
        >
          {text}
        </Button>
      )}
    />
  );
}
