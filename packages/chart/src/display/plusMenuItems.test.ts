import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import type { DrawingArm } from "../drawings/drawingController";
import type {
  KLineChartAlertRequest,
  KLineChartPlusMenuRequest,
} from "../types/client/dataAdapter";
import {
  PLUS_DRAWING_REASON,
  plusButtonHidden,
  plusHorizontalLine,
  plusIsBuy,
  plusMenuItems,
  plusPrice,
  plusShortcutRow,
  type PlusMenuInput,
} from "./plusMenuItems";

const INPUT: PlusMenuInput = {
  symbolKey: "spot_btc_usdt",
  price: 64_250.5,
  priceText: "64,250.50",
  lastPrice: 65_000,
};

/** The rows as text: a separator is "—". */
function labels(entries: readonly ActionMenuEntry[]): string[] {
  return entries.map((entry) =>
    entry.kind === "separator"
      ? "—"
      : typeof entry.label === "string"
        ? entry.label
        : "(element)"
  );
}

/** Runs the action row `id`. */
function select(entries: readonly ActionMenuEntry[], id: string) {
  const entry = entries.find((item) => item.id === id);
  assert.ok(entry !== undefined && entry.kind === "action", `no action ${id}`);
  entry.onSelect();
}

test("the menu always has Draw horizontal line at the price", () => {
  const drawn: number[] = [];
  const entries = plusMenuItems({
    ...INPUT,
    onDrawHorizontalLine: (price) => drawn.push(price),
  });
  assert.deepEqual(labels(entries), ["Draw horizontal line at 64,250.50"]);
  select(entries, "draw_horizontal_line");
  assert.deepEqual(drawn, [64_250.5]);

  // Without a drawing session the row stays, disabled with the reason.
  const [row] = plusMenuItems(INPUT);
  assert.ok(row !== undefined && row.kind === "action");
  assert.equal(row.label, "Draw horizontal line at 64,250.50");
  assert.equal(row.disabled, true);
  assert.equal(row.description, PLUS_DRAWING_REASON);
});

test("Add alert is there only with onCreateAlert and asks for the price", () => {
  const requests: KLineChartAlertRequest[] = [];
  const entries = plusMenuItems({
    ...INPUT,
    onCreateAlert: (request) => requests.push(request),
    alertShortcut: "Alt+A",
  });
  assert.deepEqual(labels(entries), [
    "Draw horizontal line at 64,250.50",
    "Add alert at 64,250.50…",
  ]);
  const alert = entries[1];
  assert.ok(alert !== undefined && alert.kind === "action");
  assert.equal(alert.shortcut, "Alt+A");
  select(entries, "add_alert");
  assert.deepEqual(requests, [
    {
      symbolKey: "spot_btc_usdt",
      price: 64_250.5,
      source: "context_menu",
      lastPrice: 65_000,
    },
  ]);
  assert.equal(
    plusMenuItems(INPUT).some((entry) => entry.id === "add_alert"),
    false
  );
});

test("the consumer's rows come after the chart's rows, with the buy side of the price", () => {
  const asked: KLineChartPlusMenuRequest[] = [];
  const consumer = (request: KLineChartPlusMenuRequest): ActionMenuEntry[] => {
    asked.push(request);
    return [
      {
        kind: "action",
        id: "buy_limit",
        label: `Buy limit at ${request.price}`,
        onSelect: () => {},
      },
    ];
  };
  const entries = plusMenuItems({
    ...INPUT,
    onCreateAlert: () => {},
    plusMenuItems: consumer,
  });
  assert.deepEqual(labels(entries), [
    "Draw horizontal line at 64,250.50",
    "Add alert at 64,250.50…",
    "—",
    "Buy limit at 64250.5",
  ]);
  assert.deepEqual(asked, [
    { symbolKey: "spot_btc_usdt", price: 64_250.5, isBuy: true },
  ]);

  // Above the last price it is a sell; no rows from the consumer means no separator.
  const above = plusMenuItems({
    ...INPUT,
    price: 66_000,
    plusMenuItems: (request) => {
      asked.push(request);
      return [];
    },
  });
  assert.equal(asked[asked.length - 1]?.isBuy, false);
  assert.deepEqual(labels(above), ["Draw horizontal line at 64,250.50"]);
});

test("a price under the last price is a buy; without a last price it is a buy", () => {
  assert.equal(plusIsBuy(99, 100), true);
  assert.equal(plusIsBuy(100, 100), false);
  assert.equal(plusIsBuy(101, 100), false);
  assert.equal(plusIsBuy(101, null), true);
});

test("the Plus price is the pointer price on the symbol's tick, else its price precision", () => {
  // The pointer price under "0.006030" acts at 0.00603, not one tick below.
  assert.equal(plusPrice(0.006029681381972114, 0.000001, 6), 0.00603);
  assert.equal(plusPrice(0.0060304, 0.000001, 6), 0.00603);
  // A tick coarser than the decimals: the nearest tick.
  assert.equal(plusPrice(100.3, 0.5, 1), 100.5);
  assert.equal(plusPrice(100.2, 0.5, 1), 100);
  assert.equal(plusPrice(64_250.537, 0.01, 2), 64_250.54);
  // Without a tick the price precision decides.
  assert.equal(plusPrice(0.006029681381972114, null, 6), 0.00603);
  assert.equal(plusPrice(64_250.537, null, 2), 64_250.54);
});

test("Draw horizontal line adds a horizontal line at the price, anchored at the last bar", () => {
  const [line, ...others] = plusHorizontalLine(64_250.5, 1_700_000_000_000);
  assert.equal(others.length, 0);
  assert.ok(line !== undefined && line.tool === "horizontalLine");
  assert.deepEqual(line.points, [
    { timestamp: 1_700_000_000_000, value: 64_250.5 },
  ]);
  // On the candle pane, as the session adds a drawing without a pane.
  assert.equal(line.pane, undefined);
});

test("the Plus button hides with the setting off, any armed tool or a replay", () => {
  assert.equal(
    plusButtonHidden({ plusButton: true, armed: null, replayOn: false }),
    null
  );
  assert.equal(
    plusButtonHidden({ plusButton: false, armed: null, replayOn: false }),
    "setting_off"
  );
  // Every tool: a click on the chart is the tool's, never the Plus menu's.
  const tools: DrawingArm[] = [
    { kind: "drawing", tool: "trendLine" },
    { kind: "drawing", tool: "brush" },
    { kind: "glyph", tool: "emoji", glyph: "🚀" },
    { kind: "measure" },
    { kind: "zoom" },
    { kind: "eraser" },
    { kind: "forecast" },
  ];
  tools.forEach((armed) => {
    assert.equal(
      plusButtonHidden({ plusButton: true, armed, replayOn: false }),
      "tool_armed",
      armed.kind
    );
  });
  assert.equal(
    plusButtonHidden({ plusButton: true, armed: null, replayOn: true }),
    "replay"
  );
  assert.equal(
    plusButtonHidden({
      plusButton: false,
      armed: { kind: "eraser" },
      replayOn: true,
    }),
    "setting_off"
  );
});

test("a key runs the first enabled consumer row that shows it", () => {
  const ran: string[] = [];
  const row = (
    id: string,
    shortcut: string | undefined,
    disabled = false
  ): ActionMenuEntry => ({
    kind: "action",
    id,
    label: id,
    shortcut,
    disabled,
    onSelect: () => ran.push(id),
  });
  const rows: ActionMenuEntry[] = [
    { kind: "separator", id: "separator" },
    row("no_key", undefined),
    row("limit", "L"),
    row("close_long", "C", true),
    row("close_short", "Shift+C"),
    row("second_limit", "L"),
  ];
  const press = (key: string, shiftKey = false) =>
    plusShortcutRow(
      rows,
      {
        key,
        code: "",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey,
      },
      false
    );

  press("l")?.onSelect();
  press("C", true)?.onSelect();
  assert.deepEqual(ran, ["limit", "close_short"]);
  // A disabled row and a key no row shows run nothing.
  assert.equal(press("c"), null);
  assert.equal(press("x"), null);
});
