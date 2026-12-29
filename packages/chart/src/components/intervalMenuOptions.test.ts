import assert from "node:assert/strict";
import { test } from "node:test";

import {
  INTERVAL_UNAVAILABLE_REASON,
  MONTH_SECONDS,
  addInterval,
  intervalControlShown,
  intervalMenu,
  intervalMenuInput,
  intervalQueryOptions,
  mergeIntervalFavorites,
  parseIntervalText,
  pickInterval,
  removeInterval,
  type IntervalEntry,
  type IntervalMenuInput,
} from "./intervalMenuOptions";

const MINUTE = 60;
const HOUR = 3_600;
const DAY = 86_400;
const WEEK = 604_800;
const SIMULATION = "Not available in Simulation";

/** A provider with minute to weekly bars, as the provider hints list them. */
const SUPPORTED = [
  MINUTE,
  3 * MINUTE,
  5 * MINUTE,
  15 * MINUTE,
  30 * MINUTE,
  HOUR,
  2 * HOUR,
  4 * HOUR,
  6 * HOUR,
  12 * HOUR,
  DAY,
  WEEK,
];

function input(overrides: Partial<IntervalMenuInput> = {}): IntervalMenuInput {
  return {
    supported: SUPPORTED,
    current: 15 * MINUTE,
    favoriteTimeframes: [],
    customTimeframes: [],
    hiddenTimeframes: [],
    ...overrides,
  };
}

/** Minute and month intervals can be built from 1m bars (this fixture's rule). */
const fromMinutes = (seconds: number) =>
  seconds % MINUTE === 0 || seconds % MONTH_SECONDS === 0;

function labels(entries: readonly IntervalEntry[]): string[] {
  return entries.map((entry) => entry.label);
}

test("without aggregation the menu lists the provider's intervals with TradingView labels", () => {
  const menu = intervalMenu(input());
  assert.deepEqual(labels(menu.options), [
    "1m",
    "3m",
    "5m",
    "15m",
    "30m",
    "1h",
    "2h",
    "4h",
    "6h",
    "12h",
    "1D",
    "1W",
  ]);
  assert.deepEqual(
    menu.options.map((option) => option.group),
    [
      "Minutes",
      "Minutes",
      "Minutes",
      "Minutes",
      "Minutes",
      "Hours",
      "Hours",
      "Hours",
      "Hours",
      "Hours",
      "Days",
      "Days",
    ]
  );
  assert.equal(menu.options[5]?.menuLabel, "1 hour");
  assert.equal(menu.options[1]?.value, String(3 * MINUTE));
});

test("with aggregation the menu still lists only the source's and the custom intervals", () => {
  // No hard-coded list: what the bars could build is not offered until it is added.
  const menu = intervalMenu(
    input({
      canAggregate: fromMinutes,
      customTimeframes: [3 * MONTH_SECONDS, MONTH_SECONDS],
    })
  );
  assert.deepEqual(labels(menu.options), [
    "1m",
    "3m",
    "5m",
    "15m",
    "30m",
    "1h",
    "2h",
    "4h",
    "6h",
    "12h",
    "1D",
    "1W",
    "1M",
    "3M",
  ]);
  const months = menu.options.filter((option) => option.label.endsWith("M"));
  assert.deepEqual(
    months.map((option) => [option.group, option.menuLabel]),
    [
      ["Days", "1 month"],
      ["Days", "3 months"],
    ]
  );
});

test("a source's seconds timeframes, stored seconds and a seconds current are never listed", () => {
  const menu = intervalMenu(
    input({
      supported: [1, 10, MINUTE, 5 * MINUTE],
      current: 10,
      favoriteTimeframes: [1, 5 * MINUTE],
      customTimeframes: [30],
      canAggregate: () => true,
    })
  );
  assert.deepEqual(labels(menu.options), ["1m", "5m"]);
  assert.deepEqual(menu.favorites, [String(5 * MINUTE)]);
  assert.deepEqual(
    menu.options.map((option) => option.group),
    ["Minutes", "Minutes"]
  );
});

test("custom intervals join their section; the current interval always stays", () => {
  const menu = intervalMenu(
    input({
      customTimeframes: [90 * MINUTE],
      current: 90 * MINUTE,
      canAggregate: fromMinutes,
    })
  );
  const custom = menu.options.find(
    (option) => option.value === String(90 * MINUTE)
  );
  assert.deepEqual(custom && [custom.label, custom.group, custom.menuLabel], [
    "90m",
    "Minutes",
    "90 minutes",
  ]);
});

test("typed text parses as TradingView reads it", () => {
  assert.equal(parseIntervalText("5m"), 5 * MINUTE);
  assert.equal(parseIntervalText("5"), 5 * MINUTE);
  assert.equal(parseIntervalText("2h"), 2 * HOUR);
  assert.equal(parseIntervalText("2H"), 2 * HOUR);
  assert.equal(parseIntervalText("1D"), DAY);
  assert.equal(parseIntervalText("1W"), WEEK);
  assert.equal(parseIntervalText("3M"), 3 * MONTH_SECONDS);
  // The chart has no seconds intervals: "30s" is no interval.
  assert.equal(parseIntervalText("30s"), null);
  assert.equal(parseIntervalText("30S"), null);
  assert.equal(parseIntervalText(" 45 m "), 45 * MINUTE);
  assert.equal(parseIntervalText(","), null);
  assert.equal(parseIntervalText("0m"), null);
  assert.equal(parseIntervalText("1T"), null);
  // The chart has no range intervals: "10R" is no interval.
  assert.equal(parseIntervalText("10R"), null);
  assert.equal(parseIntervalText("abc"), null);
});

test("Add is offered only for intervals the bars can build", () => {
  const withAggregation = input({ canAggregate: fromMinutes });
  assert.deepEqual(intervalQueryOptions("90m", withAggregation), [
    {
      value: String(90 * MINUTE),
      label: "90m",
      menuLabel: "90 minutes",
      action: "add",
    },
  ]);
  // A listed interval shows as its chip, not as a typed result.
  assert.deepEqual(intervalQueryOptions("15m", withAggregation), []);
  // Seconds are refused: no typed result, even with a seconds source.
  assert.deepEqual(intervalQueryOptions("30s", withAggregation), []);
  assert.deepEqual(
    intervalQueryOptions("1s", input({ supported: [1, ...SUPPORTED] })),
    []
  );
  // Without aggregation only the provider's own intervals can be shown: a disabled Add says why.
  assert.deepEqual(intervalQueryOptions("90m", input()), [
    {
      value: String(90 * MINUTE),
      label: "90m",
      menuLabel: "90 minutes",
      action: "add",
      disabled: true,
      disabledReason: INTERVAL_UNAVAILABLE_REASON,
    },
  ]);
  assert.deepEqual(
    intervalQueryOptions("not an interval", withAggregation),
    []
  );
});

test("adding a typed interval stores it in customTimeframes once", () => {
  const lists = {
    favoriteTimeframes: [],
    customTimeframes: [],
    hiddenTimeframes: [],
  };
  const added = addInterval(lists, 90 * MINUTE, SUPPORTED);
  assert.deepEqual(added.customTimeframes, [90 * MINUTE]);
  assert.deepEqual(
    addInterval(added, 90 * MINUTE, SUPPORTED).customTimeframes,
    [90 * MINUTE]
  );
  // A provider interval is no custom one.
  assert.deepEqual(
    addInterval(lists, 3 * MINUTE, SUPPORTED).customTimeframes,
    []
  );
  // Any other interval the bars build is a custom one (no hard-coded standard list).
  assert.deepEqual(addInterval(lists, 2 * MINUTE, SUPPORTED).customTimeframes, [
    2 * MINUTE,
  ]);
  // Adding a seconds interval is refused.
  assert.deepEqual(addInterval(lists, 30, SUPPORTED), lists);
  assert.deepEqual(addInterval(lists, 1, [1, ...SUPPORTED]), lists);
});

test("hidden intervals are left out of the menu, the starred row and the typed suggestions", () => {
  const hidden = input({
    canAggregate: fromMinutes,
    favoriteTimeframes: [5 * MINUTE, HOUR],
    hiddenTimeframes: [5 * MINUTE],
  });
  const menu = intervalMenu(hidden);
  assert.equal(
    menu.options.some((option) => option.value === String(5 * MINUTE)),
    false
  );
  assert.deepEqual(menu.favorites, [String(HOUR)]);
  // Typing another interval never suggests the hidden one.
  assert.equal(
    intervalQueryOptions("45m", hidden).some(
      (option) => option.value === String(5 * MINUTE)
    ),
    false
  );
  // Typing it offers one entry, which opens it and puts it back on the list.
  assert.deepEqual(
    intervalQueryOptions("5m", hidden).map((option) => option.action),
    ["pick"]
  );
  const picked = pickInterval(hidden, 5 * MINUTE, SUPPORTED);
  assert.equal(picked.timeframe, 5 * MINUTE);
  assert.deepEqual(picked.hiddenTimeframes, []);
  assert.deepEqual(picked.customTimeframes, []);
  assert.deepEqual(
    intervalMenu(input({ ...hidden, ...picked, current: HOUR })).favorites,
    [String(5 * MINUTE), String(HOUR)]
  );
  // While the hidden interval is the chart's, its chip shows: no typed entry.
  assert.deepEqual(
    intervalQueryOptions("5m", { ...hidden, current: 5 * MINUTE }),
    []
  );
  // Picking a listed interval changes only the interval.
  assert.deepEqual(pickInterval(hidden, HOUR, SUPPORTED), { timeframe: HOUR });
  const restored = addInterval(hidden, 5 * MINUTE, SUPPORTED);
  assert.deepEqual(restored.hiddenTimeframes, []);
  assert.deepEqual(restored.customTimeframes, []);
});

test("edit mode hides a provider interval and deletes a custom one from customTimeframes", () => {
  const lists = {
    favoriteTimeframes: [90 * MINUTE, 5 * MINUTE],
    customTimeframes: [90 * MINUTE],
    hiddenTimeframes: [],
  };
  const deleted = removeInterval(lists, 90 * MINUTE, SUPPORTED);
  assert.deepEqual(deleted.customTimeframes, []);
  assert.deepEqual(deleted.hiddenTimeframes, []);
  assert.deepEqual(deleted.favoriteTimeframes, [5 * MINUTE]);
  const after = intervalMenu(
    input({ ...deleted, canAggregate: fromMinutes, current: HOUR })
  );
  assert.equal(
    after.options.some((option) => option.value === String(90 * MINUTE)),
    false
  );

  const hidden = removeInterval(lists, 5 * MINUTE, SUPPORTED);
  assert.deepEqual(hidden.hiddenTimeframes, [5 * MINUTE]);
  assert.deepEqual(hidden.customTimeframes, [90 * MINUTE]);
});

test("before a market is picked the interval control shows nothing; a market's intervals bring it back", () => {
  const settings = {
    timeframe: 5 * MINUTE,
    favoriteTimeframes: [5 * MINUTE],
    customTimeframes: [90 * MINUTE],
    hiddenTimeframes: [],
  };
  const noRules = { canAggregate: undefined, isTimeframeAllowed: undefined };
  // No market: no source timeframes, so neither the stored interval nor a custom one is built.
  const noMarket = intervalMenuInput(settings, [], noRules);
  assert.equal(intervalControlShown(noMarket), false);
  // A market: its intervals, seconds left out and ascending (the source lacks the stored 5m).
  const market = intervalMenuInput(
    settings,
    [HOUR, 30, MINUTE, MINUTE],
    noRules
  );
  assert.equal(intervalControlShown(market), true);
  assert.deepEqual(labels(intervalMenu(market).options), ["1m", "1h"]);
  // Built intervals count: the stored 5m and the custom 90m come from the 1m bars.
  const built = intervalMenuInput(settings, [MINUTE], {
    canAggregate: fromMinutes,
    isTimeframeAllowed: undefined,
  });
  assert.deepEqual(labels(intervalMenu(built).options), ["1m", "5m", "90m"]);
});

test("menu stars keep the favourites of intervals the menu does not show", () => {
  const menu = intervalMenu(input());
  assert.deepEqual(
    mergeIntervalFavorites([90 * MINUTE, HOUR], menu.options, [
      String(5 * MINUTE),
    ]),
    [5 * MINUTE, 90 * MINUTE]
  );
  // A stored seconds star is dropped.
  assert.deepEqual(mergeIntervalFavorites([10], menu.options, []), []);
});

test("Simulation disables the rejected entries and leaving it enables them again", () => {
  const isTimeframeAllowed = (seconds: number) =>
    seconds % MINUTE === 0 && seconds <= WEEK;
  const simulation = input({
    supported: SUPPORTED,
    canAggregate: fromMinutes,
    customTimeframes: [90 * MINUTE, 3 * MONTH_SECONDS],
    isTimeframeAllowed,
  });
  const disabled = intervalMenu(simulation).options.filter(
    (option) => option.disabled
  );
  assert.deepEqual(labels(disabled), ["3M"]);
  assert.ok(disabled.every((option) => option.disabledReason === SIMULATION));
  assert.equal(
    intervalQueryOptions("2M", simulation)[0]?.disabledReason,
    SIMULATION
  );

  const live = { ...simulation, isTimeframeAllowed: undefined };
  assert.equal(
    intervalMenu(live).options.some((option) => option.disabled),
    false
  );
  assert.equal(intervalQueryOptions("2M", live)[0]?.disabled, undefined);
});
