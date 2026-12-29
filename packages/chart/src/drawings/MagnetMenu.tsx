import {
  Icon,
  StrongMagnetIcon,
  WeakMagnetIcon,
  type ActionMenuEntry,
  type IconComponent,
} from "@livtorgex/ui-kit";

import type { ChartSettingsDrawings } from "../types/client/chart";
import { DrawingGroupButton } from "./DrawingGroupButton";
import {
  useDrawingSession,
  type DrawingSession,
} from "./drawingSessionContext";
import { DRAWING_MAGNET_LABELS } from "./drawingTools";
import { MAGNETS_LABEL, SNAP_TO_INDICATORS_LABEL } from "./toolbarGroups";

type MagnetChoice = ChartSettingsDrawings["magnetChoice"];

/** The Magnets fly-out, as in TradingView. */
const MAGNET_CHOICES: readonly MagnetChoice[] = [
  "weak_magnet",
  "strong_magnet",
];

const MAGNET_ICONS: Readonly<Record<MagnetChoice, IconComponent>> = {
  weak_magnet: WeakMagnetIcon,
  strong_magnet: StrongMagnetIcon,
};

/**
 * The Magnets fly-out: Weak or Strong magnet (which also turns it on) and "Snap to
 * indicators", disabled while the magnet is off. The fly-out and Quick search show it.
 */
export function magnetMenuItems(session: DrawingSession): ActionMenuEntry[] {
  const { snapToIndicators } = session.drawingsSettings;
  return [
    ...MAGNET_CHOICES.map((choice): ActionMenuEntry => {
      const RowIcon = MAGNET_ICONS[choice];
      return {
        kind: "radio",
        id: choice,
        label: DRAWING_MAGNET_LABELS[choice],
        icon: <Icon icon={RowIcon} size="sm" tone="current" />,
        checked: session.magnet === choice,
        onSelect: () => session.setMagnetChoice(choice),
      };
    }),
    { kind: "separator", id: "separator-snap" },
    {
      kind: "toggle",
      id: "snap-to-indicators",
      label: SNAP_TO_INDICATORS_LABEL,
      checked: snapToIndicators,
      disabled: session.magnet === "normal",
      keepOpen: true,
      onCheckedChange: session.setSnapToIndicators,
    },
  ];
}

/**
 * The Magnets button: turns the chosen magnet on and off and shows it; its fly-out chooses
 * Weak or Strong magnet (which also turns it on) and toggles "Snap to indicators", disabled
 * while the magnet is off. Ctrl while moving a point flips the magnet for that move
 * (the drawing controller).
 */
export function MagnetMenu() {
  const session = useDrawingSession();
  if (session === null) {
    return null;
  }
  const { magnetChoice } = session.drawingsSettings;
  const ChoiceIcon = MAGNET_ICONS[magnetChoice];
  const items = magnetMenuItems(session);

  return (
    <DrawingGroupButton
      label={MAGNETS_LABEL}
      title={DRAWING_MAGNET_LABELS[magnetChoice]}
      icon={<Icon icon={ChoiceIcon} size="sm" tone="current" />}
      pressed={session.magnet !== "normal"}
      onClick={session.toggleMagnet}
      flyout={{ kind: "menu", items }}
    />
  );
}
