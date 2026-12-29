import type { CSSProperties } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronsDownUp,
  ChevronsUpDown,
  Maximize2,
  Minimize2,
  Trash2,
} from "lucide-react";
import type { PaneState } from "klinecharts";
import { Button, Icon, Toolbar, Tooltip } from "@livtorgex/ui-kit";

import type { PaneMove } from "../indicators/indicatorOperations";
import type { ChartButtonsVisibility } from "../types/client/chart";
import {
  paneButtonsShown,
  paneStateToggle,
  type PaneButton,
} from "./legendValues";

type Props = {
  /** The buttons of the pane (`paneButtonSet`). */
  buttons: readonly PaneButton[];
  state: PaneState;
  /** Settings → Canvas → Buttons → Pane. */
  visibility: ChartButtonsVisibility;
  /** The pointer is over the pane or its legend and buttons. */
  paneHovered: boolean;
  /** While hidden until mouse over, they keep their place in the pane's top row (`PaneTopRow`). */
  keepPlace: boolean;
  onMove: (move: PaneMove) => void;
  onStateChange: (state: PaneState) => void;
  onRemove: () => void;
};

type ButtonSpec = {
  label: string;
  icon: typeof ArrowUp;
  onClick: () => void;
};

/**
 * The style of the buttons' box: none while they show; invisible in their place while hidden
 * with `keepPlace`; else invisible at the row's top right, out of the row's flow.
 */
function hiddenStyle(
  shown: boolean,
  keepPlace: boolean
): CSSProperties | undefined {
  if (shown) {
    return undefined;
  }
  return keepPlace
    ? { visibility: "hidden" }
    : { visibility: "hidden", position: "absolute", top: 0, right: 0 };
}

/**
 * The buttons at the top right of a pane: Move pane up, Move pane down, Maximize / Restore,
 * Collapse / Expand and Remove (the price pane has no Remove). They show on
 * mouse over the pane, always or never, as the Canvas settings say.
 * They are the last item of the pane's top row (`PaneTopRow`): at its right end beside the
 * legend, or under the legend when the pane is too narrow for both and tall enough for them
 * there (a collapsed pane keeps them at its right end). While hidden until mouse over they are
 * invisible, so no pointer, focus or screen reader reaches them. With `keepPlace` they keep
 * their place, so the legend beside them keeps its width and does not re-wrap as the pointer
 * enters and leaves the pane; without it (a pane too short and narrow for them beside or under
 * the legend) they are laid out of the row, so the legend keeps the pane's whole width. Either
 * way they keep their size, so the row can measure them. Hidden ("Always invisible") takes no
 * room, nor does a pane with no buttons (the only pane of a chart).
 */
export function PaneButtons({
  buttons,
  state,
  visibility,
  paneHovered,
  keepPlace,
  onMove,
  onStateChange,
  onRemove,
}: Props) {
  if (visibility === "hidden" || buttons.length === 0) {
    return null;
  }
  const shown = paneButtonsShown(visibility, paneHovered);

  const spec = (button: PaneButton): ButtonSpec => {
    switch (button) {
      case "move_up":
        return {
          label: "Move pane up",
          icon: ArrowUp,
          onClick: () => onMove("up"),
        };
      case "move_down":
        return {
          label: "Move pane down",
          icon: ArrowDown,
          onClick: () => onMove("down"),
        };
      case "maximize":
        return {
          label: state === "maximize" ? "Restore pane" : "Maximize pane",
          icon: state === "maximize" ? Minimize2 : Maximize2,
          onClick: () => onStateChange(paneStateToggle(state, "maximize")),
        };
      case "collapse":
        return {
          label: state === "minimize" ? "Expand pane" : "Collapse pane",
          icon: state === "minimize" ? ChevronsUpDown : ChevronsDownUp,
          onClick: () => onStateChange(paneStateToggle(state, "minimize")),
        };
      case "remove":
        return { label: "Remove pane", icon: Trash2, onClick: onRemove };
      default: {
        const unexpected: never = button;
        throw new Error(`Unexpected pane button: ${String(unexpected)}`);
      }
    }
  };

  return (
    <div
      className="pointer-events-auto z-10 ml-auto shrink-0"
      style={hiddenStyle(shown, keepPlace)}
    >
      <Toolbar ariaLabel="Pane" appearance="floating" density="compact">
        {buttons.map((button) => {
          const { label, icon, onClick } = spec(button);
          return (
            <Tooltip key={button} content={label}>
              <Button
                type="button"
                variant="icon-ghost"
                size="xs"
                aria-label={label}
                onClick={onClick}
              >
                <Icon icon={icon} size="sm" tone="current" />
              </Button>
            </Tooltip>
          );
        })}
      </Toolbar>
    </div>
  );
}
