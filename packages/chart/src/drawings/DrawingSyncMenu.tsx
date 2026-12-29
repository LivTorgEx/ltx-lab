import { Globe, Link2, Link2Off } from "lucide-react";
import {
  ActionMenu,
  Button,
  Icon,
  type ActionMenuEntry,
  type IconComponent,
} from "@livtorgex/ui-kit";

import {
  useDrawingSession,
  type DrawingSession,
} from "./drawingSessionContext";
import {
  DRAWING_SYNC_CHOICES,
  DRAWING_SYNC_LABELS,
  drawingSyncChoice,
  type DrawingSyncChoice,
} from "./drawingSync";
import {
  SYNC_DRAWINGS_LABEL,
  SYNC_DRAWINGS_TITLE,
  syncChoiceChecked,
} from "./toolbarGroups";

/** Icon of each sync choice (UI kit story). */
const SYNC_ICONS: Readonly<Record<DrawingSyncChoice, IconComponent>> = {
  chart: Link2Off,
  layout: Link2,
  global: Globe,
};

/**
 * The Sync drawings menu: Not synced, Sync in layout or Sync globally for new drawings, also
 * applied to the selected drawings (a choice is checked while it is the new drawings' one, or
 * every selected drawing's). The menu and Quick search show it.
 */
export function syncMenuItems(session: DrawingSession): ActionMenuEntry[] {
  const current = session.drawingsSettings.newDrawingSync;
  const selection = session.selection;
  const selected =
    selection?.kind === "stored"
      ? selection.ids.flatMap((id): DrawingSyncChoice[] => {
          const drawing = session.drawing(id);
          return drawing === null ? [] : [drawingSyncChoice(drawing.sync)];
        })
      : [];
  return DRAWING_SYNC_CHOICES.map((choice): ActionMenuEntry => {
    const RowIcon = SYNC_ICONS[choice];
    return {
      kind: "radio",
      id: choice,
      label: DRAWING_SYNC_LABELS[choice],
      icon: <Icon icon={RowIcon} size="sm" tone="current" />,
      checked: syncChoiceChecked(choice, current, selected),
      onSelect: () => session.setNewDrawingSync(choice),
    };
  });
}

/**
 * The Sync drawings button of a chart in a multi-chart layout (`layoutId`, TradingView docs):
 * its menu chooses how new drawings sync, Not synced, Sync in layout or Sync globally, and
 * applies the choice to the selected drawings. The button shows the choice. A chart outside a
 * layout, or alone in it, shows nothing.
 */
export function DrawingSyncMenu() {
  const session = useDrawingSession();
  if (session === null || !session.syncAvailable) {
    return null;
  }
  const current = session.drawingsSettings.newDrawingSync;
  const ButtonIcon = SYNC_ICONS[current];
  const items = syncMenuItems(session);

  return (
    <ActionMenu
      items={items}
      label={SYNC_DRAWINGS_LABEL}
      side="right"
      align="start"
      size="compact"
      renderTrigger={({ open }) => (
        <Button
          type="button"
          variant="icon-ghost"
          size="sm"
          aria-label={`${SYNC_DRAWINGS_TITLE}: ${DRAWING_SYNC_LABELS[current]}`}
          title={SYNC_DRAWINGS_TITLE}
          aria-expanded={open}
        >
          <Icon icon={ButtonIcon} size="sm" tone="current" />
        </Button>
      )}
    />
  );
}
