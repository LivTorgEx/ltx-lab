import { Redo2, Undo2 } from "lucide-react";
import { Button, Icon, type ButtonSize } from "@livtorgex/ui-kit";

import { shortcutText } from "../constants/shortcuts";
import { useApplePlatform } from "../components/useChartHotkeys";
import { useUndo } from "./undoContext";

type Props = {
  size?: ButtonSize;
};

/** "Undo Add EMA (Ctrl+Z)": the action, its change and the key. */
function buttonTitle(
  action: "Undo" | "Redo",
  label: string | null,
  shortcut: string | undefined
): string {
  const text = label === null ? action : `${action} ${label}`;
  return shortcut === undefined ? text : `${text} (${shortcut})`;
}

/**
 * Undo and Redo of the top toolbar: icon buttons with the change they revert or apply again
 * in their tooltips, disabled while their stack is empty (`mod+z` / `mod+y` are
 * `useUndoHotkeys`).
 */
export function UndoRedoButtons({ size = "sm" }: Props) {
  const { undo, redo, canUndo, canRedo, undoLabel, redoLabel } = useUndo();
  const apple = useApplePlatform();
  const undoTitle = buttonTitle("Undo", undoLabel, shortcutText("undo", apple));
  const redoTitle = buttonTitle("Redo", redoLabel, shortcutText("redo", apple));

  return (
    <>
      <Button
        type="button"
        variant="icon-ghost"
        size={size}
        disabled={!canUndo}
        aria-label={undoTitle}
        title={undoTitle}
        onClick={undo}
      >
        <Icon icon={Undo2} size="sm" tone="current" />
      </Button>
      <Button
        type="button"
        variant="icon-ghost"
        size={size}
        disabled={!canRedo}
        aria-label={redoTitle}
        title={redoTitle}
        onClick={redo}
      >
        <Icon icon={Redo2} size="sm" tone="current" />
      </Button>
    </>
  );
}
