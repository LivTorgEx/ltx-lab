import { Menu } from "lucide-react";
import {
  ActionMenu,
  Button,
  Icon,
  type ActionMenuEntry,
  type ButtonSize,
} from "@livtorgex/ui-kit";

import { shortcutText } from "../constants/shortcuts";
import { useChartSettings } from "../context/chartSettings";
import {
  drawingsPanelVisible,
  withDrawingsPanelVisible,
} from "../drawings/drawingSettings";
import { partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import { useApplePlatform } from "./useChartHotkeys";

type Props = {
  /** Settings name of the chart (`chartSettingName`). */
  name: string;
  /** The chart is compact: the drawings panel starts hidden there. */
  compact: boolean;
  /** The chart has the left drawing toolbar: the menu offers "Drawings panel". */
  drawingTools: boolean;
  /** Quick search (Ctrl+K). */
  onQuickSearch: () => void;
  /** Settings…; the row is left out without it. */
  onOpenSettings?: () => void;
  /** Fullscreen mode (Shift+F). */
  onFullscreen: () => void;
  /** Fullscreen mode is on: the row leaves it. */
  fullscreenActive: boolean;
  /** Keyboard shortcuts (Ctrl+/). */
  onKeyboardShortcuts: () => void;
  size?: ButtonSize;
};

/**
 * The main menu (hamburger) of the top toolbar, as TradingView's: Quick search, Settings…,
 * Fullscreen mode, the Drawings panel check box and Keyboard shortcuts. Site and account rows
 * (Home, Help, Language, Log in) and the theme switch are not chart rows.
 */
export function ChartMainMenu({
  name,
  compact,
  drawingTools,
  onQuickSearch,
  onOpenSettings,
  onFullscreen,
  fullscreenActive,
  onKeyboardShortcuts,
  size = "sm",
}: Props) {
  const settings = useChartSettings();
  const apple = useApplePlatform();
  const panelVisible = drawingsPanelVisible(settings.drawings, compact);

  const setPanelVisible = (visible: boolean) => {
    partialUpdateChartSettings(name, (previous) => ({
      drawings: withDrawingsPanelVisible(previous.drawings, compact, visible),
    }));
    notifyChartSettingsUpdated(name);
  };

  const items: ActionMenuEntry[] = [
    {
      kind: "action",
      id: "quick_search",
      label: "Quick search",
      shortcut: shortcutText("quick_search", apple),
      onSelect: onQuickSearch,
    },
    { kind: "separator", id: "settings_separator" },
    ...(onOpenSettings === undefined
      ? []
      : [
          {
            kind: "action" as const,
            id: "settings",
            label: "Settings…",
            onSelect: onOpenSettings,
          },
        ]),
    {
      kind: "action",
      id: "fullscreen",
      label: fullscreenActive ? "Exit fullscreen mode" : "Fullscreen mode",
      shortcut: shortcutText("fullscreen", apple),
      onSelect: onFullscreen,
    },
    ...(drawingTools
      ? [
          {
            kind: "checkbox" as const,
            id: "drawings_panel",
            label: "Drawings panel",
            checked: panelVisible,
            keepOpen: true,
            onCheckedChange: setPanelVisible,
          },
        ]
      : []),
    { kind: "separator", id: "shortcuts_separator" },
    {
      kind: "action",
      id: "keyboard_shortcuts",
      label: "Keyboard shortcuts",
      shortcut: shortcutText("keyboard_shortcuts", apple),
      onSelect: onKeyboardShortcuts,
    },
  ];

  return (
    <ActionMenu
      items={items}
      label="Main menu"
      align="start"
      size="compact"
      renderTrigger={({ open }) => (
        <Button
          type="button"
          variant="icon-ghost"
          size={size}
          aria-label="Main menu"
          title="Main menu"
          aria-expanded={open}
        >
          <Icon icon={Menu} size="sm" tone="current" />
        </Button>
      )}
    />
  );
}
