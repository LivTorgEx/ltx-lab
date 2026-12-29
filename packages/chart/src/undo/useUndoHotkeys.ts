import { useChartHotkey } from "../hooks/ui/useChartHotkey";

import { shortcutCombo } from "../constants/shortcuts";
import { useUndo } from "./undoContext";

/**
 * Ctrl+Z / Ctrl+Y (Cmd on Apple platforms) undo and redo the chart's last change. Off in text
 * fields, which keep their own undo, and in dialogs and menus (`useChartHotkey`), so the
 * drawing Settings dialog's preview is not undone under it; a key with nothing to undo or
 * redo is left to the page.
 */
export function useUndoHotkeys(enabled: boolean) {
  const history = useUndo();

  useChartHotkey(
    shortcutCombo("undo"),
    (event) => {
      if (history.canUndo) {
        event.preventDefault();
        history.undo();
      }
    },
    { enabled }
  );
  useChartHotkey(
    shortcutCombo("redo"),
    (event) => {
      if (history.canRedo) {
        event.preventDefault();
        history.redo();
      }
    },
    { enabled }
  );
}
