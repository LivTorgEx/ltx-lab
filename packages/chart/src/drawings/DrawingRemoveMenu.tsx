import { Trash2 } from "lucide-react";
import { Icon, type ActionMenuEntry } from "@livtorgex/ui-kit";

import { DrawingGroupButton } from "./DrawingGroupButton";
import {
  removeObjectsLabel,
  type RemoveObjectsKind,
} from "./drawingController";
import {
  useDrawingSession,
  type DrawingSession,
} from "./drawingSessionContext";
import {
  ALWAYS_REMOVE_LOCKED_LABEL,
  REMOVE_OBJECTS_LABEL,
} from "./toolbarGroups";

/** The Remove objects fly-out, as in TradingView. */
const REMOVE_ROWS: readonly RemoveObjectsKind[] = [
  "drawings",
  "indicators",
  "all",
];

/** Which rows of the Remove objects fly-out would remove something. */
function removable(
  session: DrawingSession
): Readonly<Record<RemoveObjectsKind, boolean>> {
  const drawings = session.removableDrawingCount;
  const indicators = session.indicatorCount;
  return {
    drawings: drawings > 0,
    indicators: indicators > 0,
    all: drawings > 0 || indicators > 0,
  };
}

/**
 * The Remove objects fly-out: remove the drawings, the indicators or both, with the live
 * counts, each in one undo step (a row that would remove nothing is disabled), and "Always
 * remove locked drawings". The fly-out and Quick search show it.
 */
export function removeMenuItems(session: DrawingSession): ActionMenuEntry[] {
  const drawings = session.removableDrawingCount;
  const indicators = session.indicatorCount;
  const removes = removable(session);
  return [
    ...REMOVE_ROWS.map(
      (kind): ActionMenuEntry => ({
        kind: "action",
        id: kind,
        label: removeObjectsLabel(kind, drawings, indicators),
        disabled: !removes[kind],
        onSelect: () => session.removeObjects(kind),
      })
    ),
    { kind: "separator", id: "separator-always-remove-locked" },
    {
      kind: "toggle",
      id: "always-remove-locked",
      label: ALWAYS_REMOVE_LOCKED_LABEL,
      checked: session.drawingsSettings.alwaysRemoveLocked,
      keepOpen: true,
      onCheckedChange: session.setAlwaysRemoveLocked,
    },
  ];
}

/**
 * The Remove objects button: removes the drawings at once (no confirmation; Undo
 * brings them back). Its fly-out removes the drawings, the indicators or both, with the live
 * counts, each in one undo step, and toggles "Always remove locked drawings". A row that
 * would remove nothing is disabled.
 */
export function DrawingRemoveMenu() {
  const session = useDrawingSession();
  if (session === null) {
    return null;
  }
  const removes = removable(session);
  const items = removeMenuItems(session);

  return (
    <DrawingGroupButton
      label={REMOVE_OBJECTS_LABEL}
      title={REMOVE_OBJECTS_LABEL}
      icon={<Icon icon={Trash2} size="sm" tone="current" />}
      disabled={!removes.drawings}
      onClick={() => session.removeObjects("drawings")}
      flyout={{ kind: "menu", items }}
    />
  );
}
