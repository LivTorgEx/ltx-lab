import type { ActionMenuActionItem, ActionMenuEntry } from "@livtorgex/ui-kit";

import { tickDecimals } from "../chartTypes/boxSize";
import {
  matchesShortcutText,
  type ShortcutKeyEvent,
} from "../constants/shortcuts";
import type { DrawingArm, NewDrawing } from "../drawings/drawingController";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { drawingShape } from "../drawings/serialize";
import type {
  KLineChartAlertRequest,
  KLineChartPlusMenuRequest,
} from "../types/client/dataAdapter";

/** Why Draw horizontal line cannot run: the chart has no drawing session for it. */
export const PLUS_DRAWING_REASON = "Drawings are off on this chart";

/** What the Plus button's menu is built from. */
export type PlusMenuInput = {
  /** Exact key of the chart's symbol. */
  symbolKey: string;
  /** The price of the Plus button. */
  price: number;
  /** `price` as the price axis writes it. */
  priceText: string;
  /** The chart's last price; `null` before the bars load. */
  lastPrice: number | null;
  /** Draws a stored horizontal line at the price (the drawing session); without it the row is disabled. */
  onDrawHorizontalLine?: (price: number) => void;
  /** The app's alert form; without it there is no alert row. */
  onCreateAlert?: (request: KLineChartAlertRequest) => void;
  /** The consumer's own rows (the trade page's order rows), after the chart's rows. */
  plusMenuItems?: (
    request: KLineChartPlusMenuRequest
  ) => readonly ActionMenuEntry[];
  /** The keys of Create alert as the row shows them ("Alt+A"). */
  alertShortcut?: string;
};

/**
 * Whether an order at `price` is a buy: below the last price (today's QuickAdd rule). Without
 * a last price it is a buy.
 */
export function plusIsBuy(price: number, lastPrice: number | null): boolean {
  return lastPrice === null ? true : price < lastPrice;
}

/**
 * The price the Plus menu acts at: the pointer `price` at the nearest multiple of the symbol's
 * price tick (`tickSize`), else rounded to `pricePrecision` decimals. The menu writes this
 * price, and each row (the horizontal line, the alert, the consumer's orders) and each row key
 * acts at it, so nothing lands off the price the menu shows.
 */
export function plusPrice(
  price: number,
  tickSize: number | null,
  pricePrecision: number
): number {
  if (tickSize !== null && tickSize > 0) {
    return Number(
      (Math.round(price / tickSize) * tickSize).toFixed(tickDecimals(tickSize))
    );
  }
  return Number(price.toFixed(pricePrecision));
}

/**
 * The Plus button's menu: "Draw horizontal line at {price}" always, "Add alert at
 * {price}…" with `onCreateAlert`, then the consumer's rows after a separator.
 */
export function plusMenuItems(input: PlusMenuInput): ActionMenuEntry[] {
  const {
    symbolKey,
    price,
    priceText,
    lastPrice,
    onDrawHorizontalLine,
    onCreateAlert,
    plusMenuItems: consumerItems,
    alertShortcut,
  } = input;
  const entries: ActionMenuEntry[] = [
    {
      kind: "action",
      id: "draw_horizontal_line",
      label: `Draw horizontal line at ${priceText}`,
      disabled: onDrawHorizontalLine === undefined,
      description:
        onDrawHorizontalLine === undefined ? PLUS_DRAWING_REASON : undefined,
      onSelect: () => onDrawHorizontalLine?.(price),
    },
  ];
  if (onCreateAlert !== undefined) {
    entries.push({
      kind: "action",
      id: "add_alert",
      label: `Add alert at ${priceText}…`,
      shortcut: alertShortcut,
      // The Plus menu is a menu of the chart: it reports as the chart menu does.
      onSelect: () =>
        onCreateAlert({ symbolKey, price, source: "context_menu", lastPrice }),
    });
  }
  const consumer =
    consumerItems?.({ symbolKey, price, isBuy: plusIsBuy(price, lastPrice) }) ??
    [];
  if (consumer.length > 0) {
    entries.push(
      { kind: "separator", id: "plus_consumer_separator" },
      ...consumer
    );
  }
  return entries;
}

/**
 * The consumer row a key runs while the Plus button shows: the first enabled action row whose
 * `shortcut` is the pressed key (`matchesShortcutText`), so a key places the same order as a
 * click on the row that shows it. `null` when no row shows the key.
 */
export function plusShortcutRow(
  rows: readonly ActionMenuEntry[],
  event: ShortcutKeyEvent,
  apple: boolean
): ActionMenuActionItem | null {
  for (const row of rows) {
    if (
      row.kind === "action" &&
      row.disabled !== true &&
      row.shortcut !== undefined &&
      matchesShortcutText(event, row.shortcut, apple)
    ) {
      return row;
    }
  }
  return null;
}

/**
 * The stored line "Draw horizontal line at {price}" adds: a horizontal line with the tool's
 * defaults at `price`, anchored at `time` (the last bar's open time), on the candle pane.
 */
export function plusHorizontalLine(price: number, time: number): NewDrawing[] {
  const shape = drawingShape(
    "horizontalLine",
    [{ timestamp: time, value: price }],
    DRAWING_DEFAULTS
  );
  return shape === null ? [] : [shape];
}

/** Why the Plus button is not shown, or `null` when it is. */
export type PlusButtonHidden = "setting_off" | "tool_armed" | "replay" | null;

/**
 * Whether the Plus button is hidden: Settings → Plus button off, any tool armed (a drawing,
 * an icon, measure, zoom, the eraser or the forecast: a click is that tool's), or a bar replay
 * chosen or running.
 */
export function plusButtonHidden(state: {
  plusButton: boolean;
  armed: DrawingArm | null;
  replayOn: boolean;
}): PlusButtonHidden {
  if (!state.plusButton) {
    return "setting_off";
  }
  if (state.armed !== null) {
    return "tool_armed";
  }
  return state.replayOn ? "replay" : null;
}
