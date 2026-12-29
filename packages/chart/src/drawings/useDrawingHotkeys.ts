import { useChartHotkey } from "../hooks/ui/useChartHotkey";

import {
  shortcutCombo,
  shortcutCombos,
  type ChartShortcutId,
} from "../constants/shortcuts";
import type { NudgeDirection } from "./constraints";
import {
  drawingsTakeEscape,
  type DrawingSession,
} from "./drawingSessionContext";
import type { DrawingTool, GlyphTool } from "./types";

type Options = {
  session: DrawingSession;
  /** Keyboard shortcuts of this chart are on (one chart per page). */
  enabled: boolean;
};

/** The `index`-th combo of a shortcut with several (`constants/shortcuts.ts` order). */
function comboAt(id: ChartShortcutId, index: number): string {
  return shortcutCombos(id)[index] ?? shortcutCombo(id);
}

/**
 * The drawing shortcuts of TradingView's list (`constants/shortcuts.ts`): Esc disarms the
 * armed tool (removing the overlay in progress) and removes a finished measure, or clears the
 * selection; Delete / Backspace remove the selection (a transient drawing through its owner);
 * Alt+T, Alt+H, Alt+J, Alt+V, Alt+C, Alt+F and Alt+Shift+R arm their tools; Ctrl+Alt+H hides
 * the drawings; Ctrl+C / Ctrl+V copy and paste; the arrow keys move the selected drawings;
 * Tab / Shift+Tab move between the cells of a table drawing. Off while the text dialog is
 * open, and for keys pressed in a dialog, menu or text field (`useChartHotkey`). A key is
 * handled (`preventDefault`) only when it does something, so other handlers still run
 * otherwise.
 */
export function useDrawingHotkeys({ session, enabled }: Options) {
  const active = enabled && session.textEdit === null;
  // Arming a drawing tool also shows hidden drawings.
  const toolsActive = active && session.drawingsEnabled;
  const storedSelection =
    session.selection !== null && session.selection.kind === "stored";

  useChartHotkey(
    "escape",
    (event) => {
      if (!drawingsTakeEscape(session)) {
        return;
      }
      event.preventDefault();
      if (session.armed !== null || session.measureShown) {
        session.disarm();
      } else {
        session.deselect();
      }
    },
    { enabled: active }
  );

  const removeSelection = (event: KeyboardEvent) => {
    if (session.removeSelection()) {
      event.preventDefault();
    }
  };
  useChartHotkey(comboAt("remove_object", 0), removeSelection, {
    enabled: active && session.selection !== null,
  });
  useChartHotkey(comboAt("remove_object", 1), removeSelection, {
    enabled: active && session.selection !== null,
  });

  const arm =
    (tool: Exclude<DrawingTool, GlyphTool>) => (event: KeyboardEvent) => {
      if (session.toolAvailable(tool)) {
        event.preventDefault();
        session.armTool({ kind: "drawing", tool });
      }
    };
  useChartHotkey(shortcutCombo("trend_line"), arm("trendLine"), {
    enabled: toolsActive,
  });
  useChartHotkey(shortcutCombo("horizontal_line"), arm("horizontalLine"), {
    enabled: toolsActive,
  });
  useChartHotkey(shortcutCombo("horizontal_ray"), arm("horizontalRay"), {
    enabled: toolsActive,
  });
  useChartHotkey(shortcutCombo("vertical_line"), arm("verticalLine"), {
    enabled: toolsActive,
  });
  useChartHotkey(shortcutCombo("cross_line"), arm("crossLine"), {
    enabled: toolsActive,
  });
  useChartHotkey(shortcutCombo("fib_retracement"), arm("fibRetracement"), {
    enabled: toolsActive,
  });
  useChartHotkey(shortcutCombo("rectangle"), arm("rectangle"), {
    enabled: toolsActive,
  });

  useChartHotkey(
    shortcutCombo("hide_drawings"),
    (event) => {
      event.preventDefault();
      session.toggleHide("drawings");
    },
    { enabled: active && session.drawingsEnabled }
  );

  useChartHotkey(
    shortcutCombo("copy_object"),
    (event) => {
      if (session.copySelection()) {
        event.preventDefault();
      }
    },
    { enabled: active && storedSelection }
  );
  useChartHotkey(
    shortcutCombo("paste_object"),
    (event) => {
      if (session.paste()) {
        event.preventDefault();
      }
    },
    { enabled: active }
  );

  const nudge = (direction: NudgeDirection) => (event: KeyboardEvent) => {
    if (session.nudge(direction)) {
      event.preventDefault();
    }
  };
  // Arrow keys win over the chart's and the replay's only while drawings are selected.
  const nudging = active && storedSelection;
  useChartHotkey(comboAt("move_selection", 0), nudge("up"), {
    enabled: nudging,
  });
  useChartHotkey(comboAt("move_selection", 1), nudge("down"), {
    enabled: nudging,
  });
  useChartHotkey(comboAt("move_selection", 2), nudge("left"), {
    enabled: nudging,
  });
  useChartHotkey(comboAt("move_selection", 3), nudge("right"), {
    enabled: nudging,
  });

  const moveCell = (backwards: boolean) => (event: KeyboardEvent) => {
    if (session.moveTableCell(backwards)) {
      event.preventDefault();
    }
  };
  // The cell editor is a text field, so Tab works there too.
  const inTable = active && session.tableCell !== null;
  useChartHotkey(comboAt("table_cell", 0), moveCell(false), {
    enabled: inTable,
    allowInInputs: true,
  });
  useChartHotkey(comboAt("table_cell", 1), moveCell(true), {
    enabled: inTable,
    allowInInputs: true,
  });
}
