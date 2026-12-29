import test from "node:test";
import assert from "node:assert/strict";

import { Decimal } from "../value/decimal";
import { stringValue } from "../value/value";
import {
  decimalFromF64,
  ensureGridOrderSize,
  executionDirections,
  gridCount,
  gridMode,
  gridPlan,
  gridPlanPreview,
  gridPrices,
  gridRebalancePlan,
  gridUpdateDirections,
  minimumExecutableQuantity,
  nearestGridIndex,
  resolveGridSizing,
} from "./grid";
import { EMPTY_POSITION_SIZING } from "./sizing";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type { BotDirection, PositionSide } from "./host";
import type {
  GridAction,
  GridPlanPreview,
  GridRebalanceOrder,
  GridSpacing,
  GridStart,
  GridSymbol,
  GridUpdateAction,
} from "./grid";
import type { PositionSizing } from "./sizing";

function decimal(text: string): Decimal {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return parsed.value;
}

function dec(text: string): Value {
  return { type: "decimal", value: decimal(text) };
}

function num(value: number): Value {
  return { type: "number", value };
}

/** Normalized level texts, or the error message. */
function levels(result: ValueResult<readonly Decimal[]>): string[] | string {
  return result.ok
    ? result.value.map((price) => price.normalize().toString())
    : result.message;
}

function prices(
  lower: string,
  upper: string,
  count: number,
  spacing: GridSpacing,
  tick: string
): string[] | string {
  return levels(
    gridPrices(decimal(lower), decimal(upper), count, spacing, decimal(tick))
  );
}

function symbol(overrides: Partial<GridSymbol> = {}): GridSymbol {
  return {
    priceTickSize: decimal("0.1"),
    qtyStepSize: decimal("0.001"),
    minOrderQty: null,
    maxOrderQty: null,
    ...overrides,
  };
}

function action(overrides: Partial<GridAction> = {}): GridAction {
  return {
    side: "long",
    lower: 90,
    upper: 110,
    count: 4,
    spacing: "arithmetic",
    amount: decimal("1000"),
    ...overrides,
  };
}

function preview(result: ValueResult<GridPlanPreview>): GridPlanPreview {
  if (!result.ok) {
    throw new Error(result.message);
  }
  return result.value;
}

test("arithmetic grid prices include both bounds and even spacing", () => {
  assert.deepEqual(prices("100", "200", 4, "arithmetic", "0.1"), [
    "100",
    "125",
    "150",
    "175",
    "200",
  ]);
});

test("geometric grid prices include bounds and compound evenly", () => {
  assert.deepEqual(prices("100", "400", 2, "geometric", "0.1"), [
    "100",
    "200",
    "400",
  ]);
  assert.deepEqual(prices("100", "800", 3, "geometric", "0.01"), [
    "100",
    "200",
    "400",
    "800",
  ]);
});

test("grid prices round to the tick and drop duplicate levels", () => {
  assert.deepEqual(prices("100.03", "100.97", 4, "arithmetic", "0.1"), [
    "100",
    "100.3",
    "100.5",
    "100.7",
    "101",
  ]);
  // 10.5, 11.5, 12.5, 13.5, 14.5 round half to even: 10, 12, 12, 14, 14.
  assert.deepEqual(prices("10.5", "14.5", 4, "arithmetic", "1"), [
    "10",
    "12",
    "14",
  ]);
});

test("grid prices reject invalid inputs and ranges too narrow for the tick", () => {
  const invalid = "Grid price range, count, or tick is invalid";
  assert.equal(prices("0", "10", 4, "arithmetic", "0.1"), invalid);
  assert.equal(prices("10", "10", 4, "arithmetic", "0.1"), invalid);
  assert.equal(prices("10", "20", 1, "arithmetic", "0.1"), invalid);
  assert.equal(prices("10", "20", 1001, "arithmetic", "0.1"), invalid);
  assert.equal(prices("10", "20", 4, "arithmetic", "0"), invalid);
  assert.equal(
    prices("100", "100.2", 4, "arithmetic", "1"),
    "Grid range is too narrow for the configured price tick"
  );
});

test("the plan sizes levels from the amount and enters on the anchor's far side", () => {
  const long = preview(gridPlanPreview(action(), 100, null, symbol()));
  assert.deepEqual(long.errors, []);
  assert.deepEqual(
    long.plan.prices.map((price) => price.normalize().toString()),
    ["90", "95", "100", "105", "110"]
  );
  assert.equal(long.plan.currentIndex, 2);
  assert.equal(long.plan.quantityPerLevel.normalize().toString(), "2");
  assert.equal(long.plan.unroundedQuantityPerLevel.normalize().toString(), "2");
  assert.equal(long.plan.entryGridLevels, 2);
  assert.equal(long.plan.entryQuantity.normalize().toString(), "4");
  assert.equal(long.plan.plannedGridNotional.normalize().toString(), "1000");
  assert.equal(long.plan.step.normalize().toString(), "5");
  assert.equal(long.plan.amount.toString(), "1000");

  const short = preview(
    gridPlanPreview(action({ side: "short" }), 100, null, symbol())
  );
  assert.equal(short.plan.entryGridLevels, 2);
  assert.equal(short.plan.entryQuantity.normalize().toString(), "4");
});

test("the current level is the nearest one, the lower one on a tie", () => {
  const long = preview(gridPlanPreview(action(), 97.5, null, symbol()));
  assert.equal(long.plan.currentIndex, 1);
  assert.equal(long.plan.entryGridLevels, 3);
  assert.equal(long.plan.entryQuantity.normalize().toString(), "6");

  const short = preview(
    gridPlanPreview(action({ side: "short" }), 97.5, null, symbol())
  );
  assert.equal(short.plan.entryGridLevels, 1);

  const anchored = preview(
    gridPlanPreview(action(), 100, decimal("109"), symbol())
  );
  assert.equal(anchored.plan.currentIndex, 4);
  assert.equal(anchored.plan.entryGridLevels, 0);
  assert.equal(anchored.plan.entryQuantity.normalize().toString(), "0");

  assert.equal(nearestGridIndex([], decimal("1")), 0);
  assert.equal(
    nearestGridIndex(
      [decimal("1"), decimal("2"), decimal("3")],
      decimal("2.5")
    ),
    1
  );
});

/** Grid from 1 to 2 with two steps: levels 1, 1.5 and 2 (sum 4.5). */
function gridOneToTwo(amount: string): GridAction {
  return action({ lower: 1, upper: 2, count: 2, amount: decimal(amount) });
}

test("a quantity that rounds down to zero reports the executable minimum", () => {
  const result = preview(
    gridPlanPreview(
      gridOneToTwo("2"),
      1.5,
      null,
      symbol({
        qtyStepSize: decimal("1.0000000000000000"),
        priceTickSize: decimal("0.0001"),
      })
    )
  );
  assert.equal(
    result.errors[0],
    "Grid quantity per level estimate 0.4444 rounds down to 0 at quantity step 1; minimum executable quantity is 1"
  );
});

test("a quantity below the symbol minimum uses the quantity precision", () => {
  const result = preview(
    gridPlanPreview(
      gridOneToTwo("3.5"),
      1.5,
      null,
      symbol({
        qtyStepSize: decimal("0.0010000"),
        priceTickSize: decimal("0.0001"),
        minOrderQty: decimal("5.000000"),
      })
    )
  );
  assert.equal(
    result.errors[0],
    "Grid quantity per level 0.777 (estimate 0.7777778) is below symbol minimum 5 at quantity step 0.001"
  );
});

test("a quantity above the symbol maximum uses the quantity precision", () => {
  const result = preview(
    gridPlanPreview(
      gridOneToTwo("30"),
      1.5,
      null,
      symbol({
        qtyStepSize: decimal("0.10"),
        priceTickSize: decimal("0.0001"),
        maxOrderQty: decimal("5.00"),
      })
    )
  );
  assert.equal(
    result.errors[0],
    "Grid quantity per level 6.6 (estimate 6.66667) exceeds symbol maximum 5"
  );
});

test("the entry quantity is checked too and the plan fails on the first problem", () => {
  const limits = symbol({ maxOrderQty: decimal("5") });
  const result = preview(gridPlanPreview(action(), 90, null, limits));
  assert.equal(result.plan.entryGridLevels, 4);
  assert.deepEqual(result.errors, [
    "Grid initial entry quantity 8 (estimate 8) exceeds symbol maximum 5",
  ]);
  assert.deepEqual(gridPlan(action(), 90, null, limits), {
    ok: false,
    message:
      "Grid initial entry quantity 8 (estimate 8) exceeds symbol maximum 5",
  });
  const plan = gridPlan(action(), 100, null, symbol());
  assert.equal(plan.ok, true);
});

test("the plan rejects invalid prices, bounds, increments and counts", () => {
  const failure = (result: ValueResult<GridPlanPreview>): string =>
    result.ok ? "ok" : result.message;
  assert.equal(
    failure(gridPlanPreview(action(), 0, null, symbol())),
    "current market price must be finite and positive"
  );
  assert.equal(
    failure(gridPlanPreview(action(), Number.NaN, null, symbol())),
    "current market price must be finite and positive"
  );
  assert.equal(
    failure(gridPlanPreview(action({ lower: Infinity }), 100, null, symbol())),
    "grid lower price must be finite"
  );
  assert.equal(
    failure(gridPlanPreview(action({ lower: 0 }), 100, null, symbol())),
    "Grid price bounds or symbol increments are invalid"
  );
  assert.equal(
    failure(
      gridPlanPreview(
        action(),
        100,
        null,
        symbol({ qtyStepSize: Decimal.ZERO })
      )
    ),
    "Grid price bounds or symbol increments are invalid"
  );
  assert.equal(
    failure(gridPlanPreview(action({ count: 1 }), 100, null, symbol())),
    "Grid level count must be between 2 and 1000"
  );
});

test("execution directions intersect the bot and signal directions", () => {
  const cases: [BotDirection, BotDirection, PositionSide[]][] = [
    ["long", "long", ["long"]],
    ["long", "short", []],
    ["short", "long", []],
    ["short", "short", ["short"]],
    ["both", "long", ["long"]],
    ["both", "short", ["short"]],
    ["both", "both", ["long", "short"]],
    ["long", "both", ["long"]],
    ["short", "both", ["short"]],
  ];
  for (const [configured, signaled, expected] of cases) {
    assert.deepEqual(
      executionDirections(configured, signaled),
      expected,
      `${configured} × ${signaled}`
    );
  }
});

function countUpdate(
  side: PositionSide,
  raiseIfMissing: boolean
): GridUpdateAction {
  return { side, update: { kind: "count", count: 5 }, raiseIfMissing };
}

test("grid updates skip a missing grid unless an update raises", () => {
  const onlyLong = (side: PositionSide): boolean => side === "long";
  assert.deepEqual(
    gridUpdateDirections(
      [
        countUpdate("short", false),
        countUpdate("long", false),
        countUpdate("long", true),
        countUpdate("short", false),
      ],
      onlyLong
    ),
    { ok: true, value: ["long"] }
  );
  assert.deepEqual(
    gridUpdateDirections(
      [
        countUpdate("long", false),
        countUpdate("short", false),
        countUpdate("short", true),
      ],
      onlyLong
    ),
    {
      ok: false,
      message: "cannot update short Grid because no active Grid exists",
    }
  );
  assert.deepEqual(
    gridUpdateDirections([countUpdate("long", false)], () => false),
    { ok: true, value: [] }
  );
});

test("grid count and mode helpers cover valid and invalid values", () => {
  assert.deepEqual(gridCount(dec("7")), { ok: true, value: 7 });
  assert.deepEqual(gridCount(num(7)), { ok: true, value: 7 });
  assert.deepEqual(gridCount(dec("7.5")), {
    ok: false,
    message: "Grid count must be an integer",
  });
  assert.deepEqual(gridCount(stringValue("7")), {
    ok: false,
    message: "Grid count must be numeric",
  });
  assert.deepEqual(gridCount(num(-3)), {
    ok: false,
    message: "Grid count is out of range",
  });
  assert.deepEqual(gridCount(dec("79228162514264337593543950335")), {
    ok: false,
    message: "Grid count is out of range",
  });

  assert.deepEqual(gridMode(dec("0"), "mode"), {
    ok: true,
    value: "arithmetic",
  });
  assert.deepEqual(gridMode(num(1), "mode"), { ok: true, value: "geometric" });
  assert.deepEqual(gridMode(dec("2"), "mode"), {
    ok: false,
    message: "mode must be 0 (arithmetic) or 1 (geometric)",
  });
  assert.deepEqual(gridMode(stringValue("0"), "mode"), {
    ok: false,
    message: "mode must be numeric",
  });
});

test("decimal conversion and order size helpers cover boundaries", () => {
  const converted = decimalFromF64(1.25, "price");
  assert.equal(converted.ok && converted.value.toString(), "1.25");
  assert.deepEqual(decimalFromF64(Number.NaN, "price"), {
    ok: false,
    message: "price must be finite",
  });
  assert.deepEqual(decimalFromF64(Number.POSITIVE_INFINITY, "price"), {
    ok: false,
    message: "price must be finite",
  });

  assert.equal(
    minimumExecutableQuantity(decimal("0.001"), decimal("0.0025"))?.toString(),
    "0.003"
  );
  assert.equal(
    minimumExecutableQuantity(decimal("0.001"), null)?.toString(),
    "0.001"
  );
  assert.equal(
    minimumExecutableQuantity(decimal("0.01"), decimal("0.001"))?.toString(),
    "0.01"
  );

  assert.equal(
    ensureGridOrderSize(decimal("1"), decimal("1"), decimal("2")),
    null
  );
  assert.equal(
    ensureGridOrderSize(decimal("0.000"), null, null),
    "Grid order quantity 0.000 rounded to zero"
  );
  assert.equal(
    ensureGridOrderSize(decimal("0.5"), decimal("1"), null),
    "Grid order quantity 0.5 is below the symbol minimum 1"
  );
  assert.equal(
    ensureGridOrderSize(decimal("2.1"), null, decimal("2")),
    "Grid order quantity 2.1 exceeds the symbol maximum 2"
  );
});

function start(overrides: Partial<GridStart> = {}): GridStart {
  return {
    side: "long",
    lower: 90,
    upper: 110,
    count: 4,
    spacing: "arithmetic",
    amount: null,
    ...overrides,
  };
}

const TEN_X: PositionSizing = {
  leverage: new Decimal(BigInt(10), 0),
  margins: { long: decimal("0.5"), short: decimal("2") },
};

test("grid sizing needs a leverage and a positive margin", () => {
  assert.deepEqual(
    resolveGridSizing(
      EMPTY_POSITION_SIZING,
      [],
      [],
      [{ side: "long", margin: decimal("1") }]
    ),
    {
      ok: false,
      message: "position.set_margin requires a positive bot leverage",
    }
  );
  assert.deepEqual(
    resolveGridSizing(
      EMPTY_POSITION_SIZING,
      [start({ amount: decimal("100") })],
      [],
      []
    ),
    {
      ok: false,
      message: "algo.grid.long amount requires a positive bot leverage",
    }
  );
  assert.deepEqual(
    resolveGridSizing(
      EMPTY_POSITION_SIZING,
      [start({ side: "short" })],
      [],
      []
    ),
    {
      ok: false,
      message:
        "algo.grid.short requires a positive short position margin and bot leverage",
    }
  );
  assert.deepEqual(
    resolveGridSizing(
      TEN_X,
      [start({ amount: decimal("0.00000000000000001") })],
      [],
      []
    ),
    {
      ok: false,
      message:
        "algo.grid.long amount is too small for a positive position margin",
    }
  );
});

test("grid sizing keeps existing updates and resizes only sides without a start", () => {
  const upper: GridUpdateAction = {
    side: "short",
    update: { kind: "upper_price", price: 120 },
    raiseIfMissing: true,
  };
  const resolved = resolveGridSizing(
    TEN_X,
    [start()],
    [upper],
    [
      { side: "long", margin: decimal("0.3") },
      { side: "short", margin: decimal("1.5") },
    ]
  );
  assert.equal(resolved.ok, true);
  if (!resolved.ok) {
    return;
  }
  assert.equal(resolved.value.grid[0]?.amount.toString(), "3");
  assert.equal(resolved.value.gridUpdates.length, 2);
  assert.equal(resolved.value.gridUpdates[0], upper);
  const resize = resolved.value.gridUpdates[1];
  assert.equal(resize?.side, "short");
  assert.equal(resize?.raiseIfMissing, false);
  assert.equal(
    resize?.update.kind === "amount" && resize.update.amount.toString(),
    "15"
  );
  assert.equal(resolved.value.sizing.margins.long?.toString(), "0.3");
  assert.equal(TEN_X.margins.long?.toString(), "0.5");
});

/** Levels 100, 101, …, 200: 101 levels one apart. */
function levelsOneApart(): Decimal[] {
  return Array.from(
    { length: 101 },
    (_, index) => new Decimal(BigInt(100 + index), 0)
  );
}

type RebalanceView = {
  readonly currentIndex: number;
  readonly targetQuantity: string;
  readonly quantityDelta: string;
  readonly order: GridRebalanceOrder | null;
};

/** The rebalance with normalized quantity texts, or null for none. */
function rebalance(
  side: PositionSide,
  price: string,
  quantityPerLevel: string,
  positionQuantity: string,
  levels: readonly Decimal[] = levelsOneApart()
): RebalanceView | null {
  const plan = gridRebalancePlan(
    side,
    levels,
    decimal(price),
    decimal(quantityPerLevel),
    decimal(positionQuantity)
  );
  return plan === null
    ? null
    : {
        currentIndex: plan.currentIndex,
        targetQuantity: plan.targetQuantity.normalize().toString(),
        quantityDelta: plan.quantityDelta.normalize().toString(),
        order: plan.order,
      };
}

test("a fast move up rebalances long and short grids to the level nearest the price", () => {
  assert.deepEqual(rebalance("long", "180", "1", "30"), {
    currentIndex: 80,
    targetQuantity: "20",
    quantityDelta: "-10",
    order: { side: "sell", reduceOnly: true },
  });
  assert.deepEqual(rebalance("short", "180", "1", "50"), {
    currentIndex: 80,
    targetQuantity: "80",
    quantityDelta: "30",
    order: { side: "sell", reduceOnly: false },
  });
});

test("a fast move down rebalances long and short grids to the level nearest the price", () => {
  assert.deepEqual(rebalance("long", "120", "1", "20"), {
    currentIndex: 20,
    targetQuantity: "80",
    quantityDelta: "60",
    order: { side: "buy", reduceOnly: false },
  });
  assert.deepEqual(rebalance("short", "120", "1", "80"), {
    currentIndex: 20,
    targetQuantity: "20",
    quantityDelta: "-60",
    order: { side: "buy", reduceOnly: true },
  });
});

test("a balanced position needs no rebalance order", () => {
  assert.deepEqual(rebalance("short", "140", "1", "40"), {
    currentIndex: 40,
    targetQuantity: "40",
    quantityDelta: "0",
    order: null,
  });
  assert.deepEqual(rebalance("long", "140", "1", "60"), {
    currentIndex: 40,
    targetQuantity: "60",
    quantityDelta: "0",
    order: null,
  });
});

test("a price beyond the range rebalances to the boundary level", () => {
  assert.deepEqual(rebalance("long", "250", "1", "30"), {
    currentIndex: 100,
    targetQuantity: "0",
    quantityDelta: "-30",
    order: { side: "sell", reduceOnly: true },
  });
  assert.deepEqual(rebalance("short", "50", "1", "30"), {
    currentIndex: 0,
    targetQuantity: "0",
    quantityDelta: "-30",
    order: { side: "buy", reduceOnly: true },
  });
  assert.deepEqual(rebalance("long", "50", "1", "0"), {
    currentIndex: 0,
    targetQuantity: "100",
    quantityDelta: "100",
    order: { side: "buy", reduceOnly: false },
  });
});

test("rebalance quantities stay exact and a tie picks the lower level", () => {
  assert.deepEqual(rebalance("long", "150.5", "0.001", "0.0123"), {
    currentIndex: 50,
    targetQuantity: "0.05",
    quantityDelta: "0.0377",
    order: { side: "buy", reduceOnly: false },
  });
  assert.deepEqual(rebalance("short", "150.6", "0.001", "0.0123"), {
    currentIndex: 51,
    targetQuantity: "0.051",
    quantityDelta: "0.0387",
    order: { side: "sell", reduceOnly: false },
  });
});

test("no rebalance without levels, a positive price or a positive level quantity", () => {
  assert.equal(rebalance("long", "150", "1", "0", []), null);
  assert.equal(rebalance("long", "0", "1", "0"), null);
  assert.equal(rebalance("short", "-1", "1", "0"), null);
  assert.equal(rebalance("long", "150", "0", "0"), null);
  assert.equal(rebalance("short", "150", "-1", "0"), null);
});

test("a target quantity beyond the decimal range gives no rebalance", () => {
  assert.equal(rebalance("long", "100", Decimal.MAX.toString(), "0"), null);
});
