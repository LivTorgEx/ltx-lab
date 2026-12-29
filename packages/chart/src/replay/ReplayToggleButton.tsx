import { Rewind } from "lucide-react";
import { Button, Icon, Tooltip, type ButtonSize } from "@livtorgex/ui-kit";

import { useDrawingSession } from "../drawings/drawingSessionContext";
import { ReplayStartMenu } from "./ReplayStartMenu";
import { startReplayBarSelection, useReplaySession } from "./replayContext";

type Props = {
  size?: ButtonSize;
  /** Icon only (compact charts). */
  compact?: boolean;
};

/**
 * Replay of the top toolbar: starts choosing the start bar (an armed tool is disarmed
 * first); pressed while the replay is on, when a click ends it and a chevron opens the start
 * point menu. Disabled with the reason where replay is not available (chart type, tick
 * interval); absent where the chart has no replay.
 */
export function ReplayToggleButton({ size = "sm", compact = false }: Props) {
  const session = useReplaySession();
  const drawings = useDrawingSession();
  if (session === null) {
    return null;
  }
  const on = session.state.status !== "off";
  const reason = session.unavailableReason;
  const label = on ? "Exit bar replay" : "Bar replay";

  return (
    <div className="flex items-center" role="group" aria-label="Bar replay">
      <Tooltip content={reason ?? label}>
        <Button
          type="button"
          variant={compact ? "icon-ghost" : "ghost"}
          size={size}
          aria-label={label}
          aria-disabled={reason !== null}
          pressed={on}
          onClick={() => {
            if (reason !== null) {
              return;
            }
            if (on) {
              session.exit();
              return;
            }
            startReplayBarSelection(session, drawings);
          }}
        >
          <Icon icon={Rewind} size="sm" tone="current" />
          {compact ? null : "Replay"}
        </Button>
      </Tooltip>
      {on ? <ReplayStartMenu size={size} /> : null}
    </div>
  );
}
