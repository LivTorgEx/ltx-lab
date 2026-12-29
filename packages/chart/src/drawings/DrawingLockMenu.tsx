import { Lock, LockOpen } from "lucide-react";
import { Icon, type ActionMenuEntry } from "@livtorgex/ui-kit";

import { DrawingGroupButton } from "./DrawingGroupButton";
import {
  useDrawingSession,
  type DrawingSession,
} from "./drawingSessionContext";
import {
  DRAWING_LOCK_LABELS,
  DRAWING_LOCK_OPTIONS,
  DRAWING_LOCK_TITLES,
  LOCK_OPTIONS_LABEL,
  lockOptionOn,
} from "./toolbarGroups";

/**
 * The Lock options fly-out: Lock drawings, Lock indicators and Lock all, each toggles its
 * option (and chooses it). The fly-out and Quick search show it.
 */
export function lockMenuItems(session: DrawingSession): ActionMenuEntry[] {
  const drawings = session.drawingsSettings;
  return DRAWING_LOCK_OPTIONS.map(
    (option): ActionMenuEntry => ({
      kind: "checkbox",
      id: option,
      label: DRAWING_LOCK_LABELS[option],
      checked: lockOptionOn(drawings, option),
      onCheckedChange: () => session.toggleLock(option),
    })
  );
}

/**
 * The Lock options button: toggles the chosen option (a closed lock while it is
 * on); its fly-out Lock drawings, Lock indicators and Lock all chooses and toggles one. Lock
 * drawings keeps every drawing from moving; per-drawing locks stay.
 */
export function DrawingLockMenu() {
  const session = useDrawingSession();
  if (session === null) {
    return null;
  }
  const drawings = session.drawingsSettings;
  const on = lockOptionOn(drawings, drawings.lockOption);
  const ButtonIcon = on ? Lock : LockOpen;
  const items = lockMenuItems(session);

  return (
    <DrawingGroupButton
      label={LOCK_OPTIONS_LABEL}
      title={DRAWING_LOCK_TITLES[drawings.lockOption]}
      icon={<Icon icon={ButtonIcon} size="sm" tone="current" />}
      pressed={on}
      onClick={() => session.toggleLock(drawings.lockOption)}
      flyout={{ kind: "menu", items }}
    />
  );
}
