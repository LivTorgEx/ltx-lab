import {
  ArrowRightToLine,
  MousePointerClick,
  Pause,
  Play,
  StepForward,
  X,
} from "lucide-react";
import {
  Button,
  Icon,
  Toolbar,
  ToolbarSeparator,
  Tooltip,
} from "@livtorgex/ui-kit";

import { shortcutText, type ChartShortcutId } from "../constants/shortcuts";
import { useApplePlatform } from "../components/useChartHotkeys";
import { useDrawingSession } from "../drawings/drawingSessionContext";
import { ReplaySpeedMenu } from "./ReplaySpeedMenu";
import { ReplayStartMenu } from "./ReplayStartMenu";
import { ReplayUpdateIntervalMenu } from "./ReplayUpdateIntervalMenu";
import { startReplayBarSelection, useReplaySession } from "./replayContext";
import { useReplayHotkeys } from "./useReplayHotkeys";

type Props = {
  /** A compact chart: larger touch targets, no keyboard shortcuts. */
  compact?: boolean;
};

/**
 * The replay panel docked under the chart pane (TradingView Bar replay help), shown while the
 * replay is on: the start point, Play/Pause (Shift+Down), the speed, Forward (Shift+Right), the
 * update interval, Jump to real-time chart and close. It also turns on the replay shortcuts of
 * the active chart.
 */
export function ReplayBar({ compact = false }: Props) {
  const session = useReplaySession();
  const drawings = useDrawingSession();
  const apple = useApplePlatform();
  useReplayHotkeys({
    session,
    drawings,
    enabled: session !== null && session.hotkeysEnabled && !compact,
  });

  if (session === null || session.state.status === "off") {
    return null;
  }
  const { state } = session;
  const size = compact ? "md" : "sm";
  const withShortcut = (text: string, id: ChartShortcutId) => {
    const keys = compact ? undefined : shortcutText(id, apple);
    return keys === undefined ? text : `${text} (${keys})`;
  };
  const picking =
    state.status === "picking" || (state.status === "active" && state.picking);
  const playing = state.status === "active" && state.playing;
  const playLabel = withShortcut(
    playing ? "Pause" : "Play",
    "replay_play_pause"
  );
  const forwardLabel = withShortcut("Forward", "replay_step");
  const PlayIcon = playing ? Pause : Play;

  return (
    <Toolbar ariaLabel="Bar replay" edge="start" density="compact" wrap>
      <Tooltip content="Select bar">
        <Button
          type="button"
          variant="ghost"
          size={size}
          aria-label="Select bar"
          pressed={picking}
          onClick={() => {
            // Waiting for the first start point there is nothing to go back to (Esc or close
            // leave the replay); during a replay a second click keeps the current start.
            if (state.status === "picking") {
              return;
            }
            if (picking) {
              session.cancelPick();
              return;
            }
            startReplayBarSelection(session, drawings);
          }}
        >
          <Icon icon={MousePointerClick} size="sm" tone="current" />
          {compact ? null : "Select bar"}
        </Button>
      </Tooltip>
      <ReplayStartMenu size={size} />
      <ToolbarSeparator />
      <Tooltip content={playLabel}>
        <span className="inline-flex">
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label={playLabel}
            pressed={playing}
            disabled={!playing && !session.canPlay}
            onClick={session.togglePlay}
          >
            <Icon icon={PlayIcon} size="sm" tone="current" />
          </Button>
        </span>
      </Tooltip>
      <ReplaySpeedMenu size={size} />
      <Tooltip content={forwardLabel}>
        <span className="inline-flex">
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label={forwardLabel}
            disabled={!session.canStepForward}
            onClick={session.stepForward}
          >
            <Icon icon={StepForward} size="sm" tone="current" />
          </Button>
        </span>
      </Tooltip>
      <ToolbarSeparator />
      <ReplayUpdateIntervalMenu size={size} />
      <ToolbarSeparator />
      <Tooltip content="Jump to real-time chart">
        <span className="inline-flex">
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label="Jump to real-time chart"
            disabled={state.status !== "active"}
            onClick={session.jumpToRealtime}
          >
            <Icon icon={ArrowRightToLine} size="sm" tone="current" />
          </Button>
        </span>
      </Tooltip>
      <div className="flex-1" />
      <Tooltip content="Close bar replay">
        <Button
          type="button"
          variant="icon-ghost"
          size={size}
          aria-label="Close bar replay"
          onClick={session.exit}
        >
          <Icon icon={X} size="sm" tone="current" />
        </Button>
      </Tooltip>
    </Toolbar>
  );
}
