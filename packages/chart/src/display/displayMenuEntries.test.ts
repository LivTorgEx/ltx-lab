import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  ActionMenuCheckboxItem,
  ActionMenuEntry,
  ActionMenuRadioItem,
} from "@livtorgex/ui-kit";

import { CHART_SETTINGS_DF } from "../utils/chart";
import type { ChartSettings } from "../types/client/chart";
import {
  BREAKEVEN_UNAVAILABLE_REASON,
  PAUSED_DURING_REPLAY_REASON,
  breakevenRowReason,
  labelUnitDisabledOptions,
  tradingLabelOptions,
  tradingParts,
} from "../position/tradingLabels";
import {
  EMPTY_DISPLAY_REGISTRY,
  TRADING_HIDDEN_REASON,
  displayRows,
  registerDisplayItem,
  type DisplayItemId,
  type DisplayItemState,
  type DisplayRegistry,
} from "./displayItems";
import {
  displayMenuEntries,
  type DisplaySettingsWrite,
} from "./displayMenuEntries";

const ENABLED: DisplayItemState = { disabledReason: null, disabledOptions: [] };

/** A registry of the rows `layers` register, each under its own key. */
function registry(
  layers: readonly [DisplayItemId, DisplayItemState][]
): DisplayRegistry {
  return layers.reduce(
    (current, [id, state], index) =>
      registerDisplayItem(current, id, `layer-${index}`, state),
    EMPTY_DISPLAY_REGISTRY
  );
}

/** The menu of `settings` and the settings each of its writes stores. */
function menu(rows: DisplayRegistry, settings: ChartSettings) {
  const writes: DisplaySettingsWrite[] = [];
  const entries = displayMenuEntries(displayRows(rows, settings), (write) =>
    writes.push(write)
  );
  const stored = () =>
    writes.reduce<ChartSettings>(
      (current, write) => ({ ...current, ...write(current) }),
      settings
    );
  return { entries, stored };
}

function checkbox(
  entries: readonly ActionMenuEntry[],
  id: string
): ActionMenuCheckboxItem {
  const entry = entries.find((candidate) => candidate.id === id);
  if (entry?.kind !== "checkbox") {
    throw new Error(`${id} is not a checkbox row`);
  }
  return entry;
}

function radio(
  entries: readonly ActionMenuEntry[],
  id: string
): ActionMenuRadioItem {
  const entry = entries.find((candidate) => candidate.id === id);
  if (entry?.kind !== "radio") {
    throw new Error(`${id} is not a radio row`);
  }
  return entry;
}

const TRADE_PAGE_LAYERS: readonly [DisplayItemId, DisplayItemState][] = [
  ["open_orders", ENABLED],
  ["historical_orders", ENABLED],
  ["positions", ENABLED],
  ["liquidation_price", ENABLED],
  [
    "breakeven_price",
    { disabledReason: breakevenRowReason([]), disabledOptions: [] },
  ],
  ["historical_positions", ENABLED],
  [
    "tp_sl",
    { disabledReason: null, disabledOptions: labelUnitDisabledOptions(0.5) },
  ],
  ["price_alerts", ENABLED],
];

test("the menu lists only the rows of the mounted layers, by section", () => {
  // A backtest chart: its run's positions and fills only.
  const backtest = menu(
    registry([
      ["positions", ENABLED],
      ["historical_orders", ENABLED],
    ]),
    CHART_SETTINGS_DF
  );
  assert.deepEqual(
    backtest.entries.map((entry) => `${entry.kind}:${entry.id}`),
    ["label:trading", "checkbox:positions", "checkbox:historical_orders"]
  );

  const trade = menu(registry(TRADE_PAGE_LAYERS), CHART_SETTINGS_DF);
  assert.deepEqual(
    trade.entries.map((entry) => `${entry.kind}:${entry.id}`),
    [
      "label:trading",
      "checkbox:open_orders",
      "checkbox:positions",
      "checkbox:liquidation_price",
      "checkbox:breakeven_price",
      "checkbox:historical_orders",
      "checkbox:historical_positions",
      "separator:orders_and_positions-separator",
      "label:orders_and_positions",
      "label:tp_sl-label",
      "radio:tp_sl-value",
      "radio:tp_sl-ticks",
      "radio:tp_sl-percentage",
      "separator:chart-separator",
      "label:chart",
      "checkbox:price_alerts",
    ]
  );
  assert.deepEqual(menu(EMPTY_DISPLAY_REGISTRY, CHART_SETTINGS_DF).entries, []);
});

test("a trading row toggled off is no longer drawn by its layers", () => {
  const { entries, stored } = menu(
    registry(TRADE_PAGE_LAYERS),
    CHART_SETTINGS_DF
  );
  const openOrders = checkbox(entries, "open_orders");
  assert.equal(openOrders.checked, true);
  assert.equal(openOrders.keepOpen, true);

  openOrders.onCheckedChange(false);
  checkbox(entries, "liquidation_price").onCheckedChange(true);

  const parts = tradingParts(stored());
  assert.equal(parts.openOrders, false);
  assert.equal(parts.liquidationPrice, true);
  assert.equal(parts.positions, true);
  // The other Display values are kept.
  assert.equal(stored().display.priceAlerts, true);
});

test("the three existing keys keep their meaning and defaults", () => {
  const { entries, stored } = menu(
    registry([
      ["historical_orders", ENABLED],
      ["historical_positions", ENABLED],
      ["order_book", ENABLED],
    ]),
    CHART_SETTINGS_DF
  );
  const historicalOrders = checkbox(entries, "historical_orders");
  const historicalPositions = checkbox(entries, "historical_positions");
  const orderBook = checkbox(entries, "order_book");
  assert.deepEqual(
    [historicalOrders.checked, historicalPositions.checked, orderBook.checked],
    [true, false, true]
  );

  historicalOrders.onCheckedChange(false);
  historicalPositions.onCheckedChange(true);
  orderBook.onCheckedChange(false);

  const next = stored();
  assert.deepEqual(next.orderHistory, { show: false });
  assert.deepEqual(next.position, { showFinished: true });
  assert.deepEqual(next.orderBook, { show: false });
  // The bot and worker finished positions follow Historical positions.
  assert.equal(tradingParts(next).positionHistory, true);
  assert.equal(tradingParts(next).orderHistory, false);
});

test("bug 00247: Spread is its own row right after Order book lines, on by default, and each row toggles only its own layer", () => {
  const { entries, stored } = menu(
    registry([
      ["order_book", ENABLED],
      ["spread", ENABLED],
    ]),
    CHART_SETTINGS_DF
  );
  const ids = entries.map((entry) => entry.id);
  assert.equal(ids.indexOf("spread"), ids.indexOf("order_book") + 1);
  const spread = checkbox(entries, "spread");
  assert.equal(spread.label, "Spread");
  assert.equal(spread.checked, true);

  checkbox(entries, "order_book").onCheckedChange(false);
  assert.deepEqual(stored().orderBook, { show: false });
  assert.equal(stored().display.spread, true);

  spread.onCheckedChange(false);
  assert.equal(stored().display.spread, false);
  assert.deepEqual(stored().orderBook, { show: false });
  assert.deepEqual(stored().display, {
    ...CHART_SETTINGS_DF.display,
    spread: false,
  });
});

test("while Hide positions and orders is on, the trading rows say why and draw nothing", () => {
  const hidden: ChartSettings = {
    ...CHART_SETTINGS_DF,
    drawings: { ...CHART_SETTINGS_DF.drawings, tradingVisible: false },
  };
  const { entries } = menu(registry(TRADE_PAGE_LAYERS), hidden);

  for (const id of ["open_orders", "positions", "historical_orders"]) {
    const row = checkbox(entries, id);
    assert.equal(row.disabled, true, id);
    assert.equal(row.description, TRADING_HIDDEN_REASON, id);
  }
  // The checked TP/SL choice carries the row's reason.
  assert.equal(radio(entries, "tp_sl-value").disabled, true);
  assert.equal(
    radio(entries, "tp_sl-value").description,
    TRADING_HIDDEN_REASON
  );
  // Price alerts are not trading: still usable.
  assert.equal(checkbox(entries, "price_alerts").disabled, false);
  assert.ok(Object.values(tradingParts(hidden)).every((part) => !part));
});

test("a TP/SL choice is stored and read back as the label unit", () => {
  const { entries, stored } = menu(
    registry(TRADE_PAGE_LAYERS),
    CHART_SETTINGS_DF
  );
  assert.equal(radio(entries, "tp_sl-value").checked, true);

  radio(entries, "tp_sl-percentage").onSelect();

  const next = stored();
  assert.equal(next.display.tpSlLabel, "percentage");
  assert.equal(next.display.positionPnl, "value");
  assert.equal(tradingLabelOptions(next.display, 0.5).tpSl, "percentage");
});

test("rows a layer cannot use now are disabled with its reason", () => {
  const { entries } = menu(
    registry([
      [
        "tp_sl",
        {
          disabledReason: null,
          disabledOptions: labelUnitDisabledOptions(null),
        },
      ],
      [
        "breakeven_price",
        { disabledReason: breakevenRowReason([]), disabledOptions: [] },
      ],
      [
        "order_book",
        { disabledReason: PAUSED_DURING_REPLAY_REASON, disabledOptions: [] },
      ],
    ]),
    CHART_SETTINGS_DF
  );

  const ticks = radio(entries, "tp_sl-ticks");
  assert.equal(ticks.disabled, true);
  assert.equal(ticks.description, "No tick size for this symbol");
  assert.equal(radio(entries, "tp_sl-percentage").disabled, false);
  assert.equal(checkbox(entries, "breakeven_price").disabled, true);
  assert.equal(
    checkbox(entries, "breakeven_price").description,
    BREAKEVEN_UNAVAILABLE_REASON
  );
  assert.equal(checkbox(entries, "order_book").disabled, true);
  assert.equal(
    checkbox(entries, "order_book").description,
    "Paused during replay"
  );
});
