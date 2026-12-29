import { useChartHotkey } from "../hooks/ui/useChartHotkey";

import { shortcutCombo } from "../constants/shortcuts";
import { useApplePlatform } from "../components/useChartHotkeys";
import {
  drawingsTakeEscape,
  type DrawingSession,
} from "../drawings/drawingSessionContext";
import type { ReplaySession } from "./replayContext";
import { replayKeyCommand } from "./replayState";

type Options = {
  session: ReplaySession | null;
  /** The chart's drawing session: its Esc (cancel a tool, deselect) comes first. */
  drawings: DrawingSession | null;
  /** Keyboard shortcuts of this chart are on (the active chart, not a compact chart). */
  enabled: boolean;
};

/**
 * Replay shortcuts (`constants/shortcuts.ts`, scope `replay`): Shift+Down plays or pauses,
 * Shift+Right steps forward; Esc cancels choosing the start bar. The plain arrows are no
 * replay keys (they scroll the chart). Esc is left to the drawings while a tool is armed, a
 * finished measure shows or a drawing is selected (`drawingsTakeEscape`). Keys are handled
 * (`preventDefault`) only when they do something. The keys also work with focus on a toolbar
 * control, such as the replay panel's own buttons. A kit `Toolbar` handles only the arrows
 * along its orientation (it moves focus with them and calls `preventDefault`), and
 * `useHotkey` skips a handled key, so those arrows still move between the items.
 */
export function useReplayHotkeys({ session, drawings, enabled }: Options) {
  const apple = useApplePlatform();
  const active = session?.state.status === "active";
  const picking =
    session?.state.status === "picking" ||
    (session?.state.status === "active" && session.state.picking);
  const keysEnabled = enabled && active;

  const onReplayKey = (event: KeyboardEvent) => {
    if (session === null) {
      return;
    }
    switch (replayKeyCommand(event, apple)) {
      case "play_pause":
        if (
          session.state.status !== "active" ||
          (!session.state.playing && !session.canPlay)
        ) {
          return;
        }
        event.preventDefault();
        session.togglePlay();
        return;
      case "step_forward":
        if (!session.canStepForward) {
          return;
        }
        event.preventDefault();
        session.stepForward();
        return;
      case null:
        return;
    }
  };

  useChartHotkey(shortcutCombo("replay_play_pause"), onReplayKey, {
    enabled: keysEnabled,
  });
  useChartHotkey(shortcutCombo("replay_step"), onReplayKey, {
    enabled: keysEnabled,
  });
  useChartHotkey(
    "escape",
    (event) => {
      if (
        session === null ||
        (drawings !== null && drawingsTakeEscape(drawings))
      ) {
        return;
      }
      event.preventDefault();
      session.cancelPick();
    },
    { enabled: enabled && picking }
  );
}
