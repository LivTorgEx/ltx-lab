import { Ellipsis, Eye, EyeOff, Settings, Trash2 } from "lucide-react";
import type { PaneState } from "klinecharts";
import {
  ActionMenu,
  Button,
  Icon,
  Tooltip,
  type ActionMenuEntry,
} from "@livtorgex/ui-kit";

import {
  INDICATOR_PIN_LABELS,
  type IndicatorPaneMove,
  type IndicatorVisualOrder,
} from "../indicators/indicatorOperations";
import type { PnlSeriesPane } from "../indicators/pnlSeries";
import type { ChartIndicatorPin } from "../types/client/chart";
import type { IndicatorMoreParts, LegendRowActionSet } from "./legendValues";
import { paneStateToggle } from "./legendValues";

/** The Pin to scale choices of the More menu, in menu order (unverified). */
const PIN_CHOICES: readonly ChartIndicatorPin[] = [
  "right",
  "left",
  "new_right",
  "new_left",
  "none",
];

/** What the More menu of an indicator row does. */
export type IndicatorMenuHandlers = {
  /** Move to ▸ of a stored indicator. */
  onMoveTo: (move: IndicatorPaneMove) => void;
  /** Move to ▸ of a "Bot PnL" line: its pane setting. */
  botPnlPane: {
    pane: PnlSeriesPane;
    onChange: (pane: PnlSeriesPane) => void;
  } | null;
  /** The Pin to scale choice that is checked (`checkedIndicatorPin` of the stored pin). */
  pin: ChartIndicatorPin;
  onPin: (pin: ChartIndicatorPin) => void;
  onVisualOrder: (order: IndicatorVisualOrder) => void;
  /** `null`: no Copy row (no chart clipboard). */
  onCopy: (() => void) | null;
  paneState: PaneState;
  onPaneState: (state: PaneState) => void;
  /** `null`: no Settings… row. */
  onSettings: (() => void) | null;
  hidden: boolean;
  onToggleHidden: () => void;
  /** `null`: no Remove row. */
  onRemove: (() => void) | null;
};

/**
 * The More menu of an indicator row, in TradingView's order (unverified): Move to ▸, Pin to
 * scale ▸, Visual order ▸, Copy, Maximize pane, Collapse pane, separator, Settings…, Hide, Remove.
 * Maximize pane and Collapse pane show only where the pane offers them (`paneStateChoices`).
 * The series context menu (right-click on an indicator line) shows the same entries.
 */
export function indicatorMenuEntries(
  parts: IndicatorMoreParts,
  handlers: IndicatorMenuHandlers
): ActionMenuEntry[] {
  const entries: ActionMenuEntry[] = [];
  if (parts.moveTo === "panes") {
    entries.push({
      kind: "submenu",
      id: "move-to",
      label: "Move to",
      items: [
        {
          kind: "action",
          id: "pane-above",
          label: "Existing pane above",
          disabled: !parts.paneAbove,
          onSelect: () => handlers.onMoveTo("pane_above"),
        },
        {
          kind: "action",
          id: "pane-below",
          label: "Existing pane below",
          disabled: !parts.paneBelow,
          onSelect: () => handlers.onMoveTo("pane_below"),
        },
        {
          kind: "action",
          id: "new-pane-above",
          label: "New pane above",
          onSelect: () => handlers.onMoveTo("new_pane_above"),
        },
        {
          kind: "action",
          id: "new-pane-below",
          label: "New pane below",
          onSelect: () => handlers.onMoveTo("new_pane_below"),
        },
      ],
    });
  }
  const botPnlPane = handlers.botPnlPane;
  if (parts.moveTo === "bot_pnl" && botPnlPane !== null) {
    entries.push({
      kind: "submenu",
      id: "move-to",
      label: "Move to",
      items: [
        {
          kind: "radio",
          id: "shared-pane",
          label: "Bot PnL pane",
          checked: botPnlPane.pane === "shared",
          onSelect: () => botPnlPane.onChange("shared"),
        },
        {
          kind: "radio",
          id: "own-pane",
          label: "New pane",
          checked: botPnlPane.pane === "own",
          onSelect: () => botPnlPane.onChange("own"),
        },
      ],
    });
  }
  if (parts.stored) {
    entries.push(
      {
        kind: "submenu",
        id: "pin-to-scale",
        label: "Pin to scale",
        items: PIN_CHOICES.map(
          (pin): ActionMenuEntry => ({
            kind: "radio",
            id: `pin-${pin}`,
            label: INDICATOR_PIN_LABELS[pin],
            checked: handlers.pin === pin,
            onSelect: () => handlers.onPin(pin),
          })
        ),
      },
      {
        kind: "submenu",
        id: "visual-order",
        label: "Visual order",
        items: [
          {
            kind: "action",
            id: "bring-to-front",
            label: "Bring to front",
            onSelect: () => handlers.onVisualOrder("front"),
          },
          {
            kind: "action",
            id: "send-to-back",
            label: "Send to back",
            onSelect: () => handlers.onVisualOrder("back"),
          },
        ],
      }
    );
    const { onCopy } = handlers;
    if (onCopy !== null) {
      entries.push({
        kind: "action",
        id: "copy",
        label: "Copy",
        onSelect: onCopy,
      });
    }
  }
  if (parts.maximize) {
    entries.push({
      kind: "action",
      id: "maximize-pane",
      label:
        handlers.paneState === "maximize" ? "Restore pane" : "Maximize pane",
      onSelect: () =>
        handlers.onPaneState(paneStateToggle(handlers.paneState, "maximize")),
    });
  }
  if (parts.collapse) {
    entries.push({
      kind: "action",
      id: "collapse-pane",
      label:
        handlers.paneState === "minimize" ? "Expand pane" : "Collapse pane",
      onSelect: () =>
        handlers.onPaneState(paneStateToggle(handlers.paneState, "minimize")),
    });
  }
  if (entries.length > 0) {
    entries.push({ kind: "separator", id: "separator" });
  }
  const { onSettings, onRemove } = handlers;
  if (onSettings !== null) {
    entries.push({
      kind: "action",
      id: "settings",
      label: "Settings…",
      icon: <Icon icon={Settings} size="sm" tone="current" />,
      onSelect: onSettings,
    });
  }
  entries.push({
    kind: "action",
    id: "hide",
    label: handlers.hidden ? "Show" : "Hide",
    icon: handlers.hidden ? (
      <Icon icon={EyeOff} size="sm" tone="current" />
    ) : (
      <Icon icon={Eye} size="sm" tone="current" />
    ),
    onSelect: handlers.onToggleHidden,
  });
  if (onRemove !== null) {
    entries.push({
      kind: "action",
      id: "remove",
      label: "Remove",
      tone: "danger",
      icon: <Icon icon={Trash2} size="sm" tone="current" />,
      onSelect: onRemove,
    });
  }
  return entries;
}

type Props = {
  /** The row's name, for the button group's accessible name. */
  name: string;
  hidden: boolean;
  actions: LegendRowActionSet;
  onToggleHidden: () => void;
  onSettings: () => void;
  onRemove: () => void;
  moreItems: readonly ActionMenuEntry[];
};

/**
 * The buttons of a legend row: Hide, Settings, Remove and More, as small 14 px icons in the
 * row's line right after its name and inputs (the klinecharts indicator tooltip's feature icons:
 * no box, transparent, always shown). The kit's `text` buttons at `xs` sit in text.
 */
export function LegendRowActions({
  name,
  hidden,
  actions,
  onToggleHidden,
  onSettings,
  onRemove,
  moreItems,
}: Props) {
  const hideLabel = hidden ? "Show" : "Hide";
  return (
    <div
      role="group"
      aria-label={`${name} actions`}
      className="flex shrink-0 items-center gap-1"
    >
      {actions.hide ? (
        <Tooltip content={hideLabel}>
          <Button
            type="button"
            variant="text"
            size="xs"
            aria-label={hideLabel}
            onClick={onToggleHidden}
          >
            {hidden ? (
              <Icon icon={EyeOff} size="xs" tone="current" />
            ) : (
              <Icon icon={Eye} size="xs" tone="current" />
            )}
          </Button>
        </Tooltip>
      ) : null}
      {actions.settings ? (
        <Tooltip content="Settings">
          <Button
            type="button"
            variant="text"
            size="xs"
            aria-label="Settings"
            onClick={onSettings}
          >
            <Icon icon={Settings} size="xs" tone="current" />
          </Button>
        </Tooltip>
      ) : null}
      {actions.remove ? (
        <Tooltip content="Remove">
          <Button
            type="button"
            variant="text"
            size="xs"
            aria-label="Remove"
            onClick={onRemove}
          >
            <Icon icon={Trash2} size="xs" tone="current" />
          </Button>
        </Tooltip>
      ) : null}
      {actions.more && moreItems.length > 0 ? (
        <ActionMenu
          label="More"
          items={moreItems}
          align="start"
          renderTrigger={({ open }) => (
            <Button
              type="button"
              variant="text"
              size="xs"
              aria-label="More"
              pressed={open}
            >
              <Icon icon={Ellipsis} size="xs" tone="current" />
            </Button>
          )}
        />
      ) : null}
    </div>
  );
}
