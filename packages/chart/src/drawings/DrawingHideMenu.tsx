import { Eye } from "lucide-react";
import {
  HideDrawingsIcon,
  HideIndicatorsIcon,
  HidePositionsAndOrdersIcon,
  Icon,
  type ActionMenuEntry,
  type IconComponent,
} from "@livtorgex/ui-kit";

import { useApplePlatform } from "../components/useChartHotkeys";
import { shortcutText } from "../constants/shortcuts";
import { DrawingGroupButton } from "./DrawingGroupButton";
import type { DrawingHideOption } from "./drawingController";
import {
  useDrawingSession,
  type DrawingSession,
} from "./drawingSessionContext";
import {
  DRAWING_HIDE_LABELS,
  DRAWING_HIDE_OPTIONS,
  DRAWING_HIDE_TITLES,
  HIDE_OPTIONS_LABEL,
  hideOptionOn,
} from "./toolbarGroups";

/**
 * The button's icon for each chosen Hide option (UI kit story); the fly-out rows are text, as in
 * TradingView.
 */
const HIDE_ICONS: Readonly<Record<DrawingHideOption, IconComponent>> = {
  drawings: HideDrawingsIcon,
  indicators: HideIndicatorsIcon,
  trading: HidePositionsAndOrdersIcon,
  all: Eye,
};

/**
 * The Hide options fly-out: Hide drawings (with Ctrl+Alt+H, `keys`), Hide indicators, Hide
 * positions and orders and Hide all, each toggles its option (and chooses it). The fly-out and
 * Quick search show it.
 */
export function hideMenuItems(
  session: DrawingSession,
  keys: string | undefined
): ActionMenuEntry[] {
  const drawings = session.drawingsSettings;
  return DRAWING_HIDE_OPTIONS.map(
    (row): ActionMenuEntry => ({
      kind: "checkbox",
      id: row,
      label: DRAWING_HIDE_LABELS[row],
      checked: hideOptionOn(drawings, row),
      ...(row === "drawings" && keys !== undefined ? { shortcut: keys } : {}),
      onCheckedChange: () => session.toggleHide(row),
    })
  );
}

/**
 * The Hide options button: toggles the chosen option (Ctrl+Alt+H hides the
 * drawings); its fly-out Hide drawings, Hide indicators, Hide positions and orders and Hide
 * all chooses and toggles one. The button shows pressed while its option hides.
 */
export function DrawingHideMenu() {
  const session = useDrawingSession();
  const apple = useApplePlatform();
  if (session === null) {
    return null;
  }
  const drawings = session.drawingsSettings;
  const option = drawings.hideOption;
  const ButtonIcon = HIDE_ICONS[option];
  const keys = shortcutText("hide_drawings", apple);
  const title =
    option === "drawings" && keys !== undefined
      ? `${DRAWING_HIDE_TITLES[option]} (${keys})`
      : DRAWING_HIDE_TITLES[option];
  const items = hideMenuItems(session, keys);

  return (
    <DrawingGroupButton
      label={HIDE_OPTIONS_LABEL}
      title={title}
      icon={<Icon icon={ButtonIcon} size="sm" tone="current" />}
      pressed={hideOptionOn(drawings, option)}
      onClick={() => session.toggleHide(option)}
      flyout={{ kind: "menu", items }}
    />
  );
}
