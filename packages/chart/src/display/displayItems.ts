import type {
  ChartSettings,
  ChartSettingsDisplay,
  ChartTradingLabelUnit,
} from "../types/client/chart";

/** The Display menu's sections, in menu order. */
export const DISPLAY_SECTIONS = [
  { id: "trading", label: "Trading" },
  { id: "orders_and_positions", label: "Orders and positions" },
  { id: "chart", label: "Chart" },
] as const;

export type DisplaySectionId = (typeof DISPLAY_SECTIONS)[number]["id"];

type DisplayItemBase = {
  id: string;
  label: string;
  section: DisplaySectionId;
  /** Draws orders or positions: disabled while Hide positions and orders is on. */
  trading: boolean;
};

/** A checkbox row. */
export type DisplayToggleItem = DisplayItemBase & {
  kind: "toggle";
  read: (settings: ChartSettings) => boolean;
  write: (settings: ChartSettings, checked: boolean) => Partial<ChartSettings>;
};

export type DisplayChoiceOption = {
  value: string;
  label: string;
  write: (settings: ChartSettings) => Partial<ChartSettings>;
};

/** A row of radio choices. */
export type DisplayChoiceItem = DisplayItemBase & {
  kind: "choice";
  options: readonly DisplayChoiceOption[];
  /** The `value` of the chosen option. */
  read: (settings: ChartSettings) => string;
};

export type DisplayItem = DisplayToggleItem | DisplayChoiceItem;

type DisplayFlag = {
  [K in keyof ChartSettingsDisplay]: ChartSettingsDisplay[K] extends boolean
    ? K
    : never;
}[keyof ChartSettingsDisplay];

function displayToggle<Id extends string>(
  id: Id,
  label: string,
  section: DisplaySectionId,
  trading: boolean,
  flag: DisplayFlag
): DisplayToggleItem & { id: Id } {
  return {
    kind: "toggle",
    id,
    label,
    section,
    trading,
    read: (settings) => settings.display[flag],
    write: (settings, checked) => ({
      display: { ...settings.display, [flag]: checked },
    }),
  };
}

const LABEL_UNITS: readonly { value: ChartTradingLabelUnit; label: string }[] =
  [
    { value: "value", label: "Value" },
    { value: "ticks", label: "Ticks" },
    { value: "percentage", label: "Percentage" },
  ];

function labelUnitChoice<Id extends string>(
  id: Id,
  label: string,
  key: "tpSlLabel" | "positionPnl"
): DisplayChoiceItem & { id: Id } {
  return {
    kind: "choice",
    id,
    label,
    section: "orders_and_positions",
    trading: true,
    options: LABEL_UNITS.map(({ value, label: optionLabel }) => ({
      value,
      label: optionLabel,
      write: (settings) => ({ display: { ...settings.display, [key]: value } }),
    })),
    read: (settings) => settings.display[key],
  };
}

const LINE_ALIGNMENTS: readonly {
  value: ChartSettingsDisplay["lineAlignment"];
  label: string;
}[] = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];

/** Every Display row, in menu order. A row shows while the layer that draws it is mounted. */
export const DISPLAY_ITEMS = [
  displayToggle("open_orders", "Open orders", "trading", true, "openOrders"),
  displayToggle("positions", "Cost of positions", "trading", true, "positions"),
  displayToggle(
    "liquidation_price",
    "Liquidation price",
    "trading",
    true,
    "liquidationPrice"
  ),
  displayToggle(
    "breakeven_price",
    "Breakeven price",
    "trading",
    true,
    "breakevenPrice"
  ),
  {
    kind: "toggle",
    id: "historical_orders",
    label: "Historical orders",
    section: "trading",
    trading: true,
    read: (settings) => settings.orderHistory.show,
    write: (_settings, checked) => ({ orderHistory: { show: checked } }),
  },
  {
    kind: "toggle",
    id: "historical_positions",
    label: "Historical positions",
    section: "trading",
    trading: true,
    read: (settings) => settings.position.showFinished,
    write: (_settings, checked) => ({ position: { showFinished: checked } }),
  },
  {
    kind: "toggle",
    id: "order_book",
    label: "Order book lines",
    section: "trading",
    trading: false,
    read: (settings) => settings.orderBook.show,
    write: (_settings, checked) => ({ orderBook: { show: checked } }),
  },
  displayToggle("spread", "Spread", "trading", false, "spread"),
  labelUnitChoice("tp_sl", "TP/SL display", "tpSlLabel"),
  labelUnitChoice("position_pnl", "Position P&L", "positionPnl"),
  displayToggle(
    "execution_labels",
    "Execution labels",
    "orders_and_positions",
    true,
    "executionLabels"
  ),
  displayToggle(
    "extend_lines_left",
    "Extend lines left",
    "orders_and_positions",
    true,
    "extendLinesLeft"
  ),
  {
    kind: "choice",
    id: "label_alignment",
    label: "Label alignment",
    section: "orders_and_positions",
    trading: true,
    options: LINE_ALIGNMENTS.map(({ value, label }) => ({
      value,
      label,
      write: (settings) => ({
        display: { ...settings.display, lineAlignment: value },
      }),
    })),
    read: (settings) => settings.display.lineAlignment,
  },
  displayToggle(
    "trading_on_screenshots",
    "Orders and positions on screenshots",
    "orders_and_positions",
    true,
    "tradingOnScreenshots"
  ),
  {
    kind: "toggle",
    id: "countdown",
    label: "Countdown",
    section: "chart",
    trading: false,
    read: (settings) => settings.scale.labels.countdown,
    write: (settings, checked) => ({
      scale: {
        ...settings.scale,
        labels: { ...settings.scale.labels, countdown: checked },
      },
    }),
  },
  {
    kind: "toggle",
    id: "y_axis",
    label: "Y-axis",
    section: "chart",
    trading: false,
    read: (settings) => settings.scale.visible,
    write: (settings, checked) => ({
      scale: { ...settings.scale, visible: checked },
    }),
  },
  displayToggle("price_alerts", "Price alerts", "chart", false, "priceAlerts"),
  displayToggle(
    "high_low_marks",
    "High and low marks",
    "chart",
    false,
    "highLowMarks"
  ),
] as const satisfies readonly DisplayItem[];

export type DisplayItemId = (typeof DISPLAY_ITEMS)[number]["id"];

/** What a mounted layer tells about its row. */
export type DisplayItemState = {
  /** Why the row cannot be used now ("Paused during replay"), or `null`. */
  disabledReason: string | null;
  /** Options this layer cannot draw now, with the reason ("Ticks" without a tick size). */
  disabledOptions: readonly { value: string; reason: string }[];
};

/** The rows registered by the mounted layers: per row, each registration's state by its key. */
export type DisplayRegistry = ReadonlyMap<
  DisplayItemId,
  ReadonlyMap<string, DisplayItemState>
>;

export const EMPTY_DISPLAY_REGISTRY: DisplayRegistry = new Map();

function sameState(a: DisplayItemState, b: DisplayItemState): boolean {
  return (
    a.disabledReason === b.disabledReason &&
    a.disabledOptions.length === b.disabledOptions.length &&
    a.disabledOptions.every((option, index) => {
      const other = b.disabledOptions[index];
      return (
        other !== undefined &&
        option.value === other.value &&
        option.reason === other.reason
      );
    })
  );
}

/**
 * `registry` with the registration `key` of row `id` set to `state`; the same registry when
 * that registration already has an equal state, so registering again renders nothing.
 */
export function registerDisplayItem(
  registry: DisplayRegistry,
  id: DisplayItemId,
  key: string,
  state: DisplayItemState
): DisplayRegistry {
  const current = registry.get(id)?.get(key);
  if (current !== undefined && sameState(current, state)) {
    return registry;
  }
  const next = new Map(registry);
  next.set(id, new Map(registry.get(id)).set(key, state));
  return next;
}

/** `registry` without the registration `key` of row `id`. */
export function unregisterDisplayItem(
  registry: DisplayRegistry,
  id: DisplayItemId,
  key: string
): DisplayRegistry {
  const registrations = registry.get(id);
  if (registrations === undefined || !registrations.has(key)) {
    return registry;
  }
  const next = new Map(registry);
  const rest = new Map(registrations);
  rest.delete(key);
  if (rest.size === 0) {
    next.delete(id);
  } else {
    next.set(id, rest);
  }
  return next;
}

export type DisplayChoiceRowOption = DisplayChoiceOption & {
  disabledReason: string | null;
};

/** A row of the Display menu with its current value. */
export type DisplayRow =
  | {
      kind: "toggle";
      item: DisplayToggleItem;
      checked: boolean;
      disabledReason: string | null;
    }
  | {
      kind: "choice";
      item: DisplayChoiceItem;
      value: string;
      options: readonly DisplayChoiceRowOption[];
      disabledReason: string | null;
    };

/** Reason of the trading rows while Hide positions and orders is on. */
export const TRADING_HIDDEN_REASON = "Hidden by Hide positions and orders";

/**
 * A reason every registration gives (one usable layer keeps the row usable); `null` when
 * one gives none.
 */
function sharedReason(reasons: readonly (string | null)[]): string | null {
  const [first] = reasons;
  return first !== undefined && reasons.every((reason) => reason !== null)
    ? first
    : null;
}

function itemReason(
  item: DisplayItem,
  states: readonly DisplayItemState[],
  settings: ChartSettings
): string | null {
  if (item.trading && !settings.drawings.tradingVisible) {
    return TRADING_HIDDEN_REASON;
  }
  return sharedReason(states.map((state) => state.disabledReason));
}

function optionReason(
  value: string,
  states: readonly DisplayItemState[]
): string | null {
  return sharedReason(
    states.map(
      (state) =>
        state.disabledOptions.find((option) => option.value === value)
          ?.reason ?? null
    )
  );
}

/**
 * The Display menu rows in catalogue order: the registered rows, or every row when the chart
 * has no registry (`null`, outside a `DisplayItemsProvider`).
 */
export function displayRows(
  registry: DisplayRegistry | null,
  settings: ChartSettings
): DisplayRow[] {
  const rows: DisplayRow[] = [];
  for (const item of DISPLAY_ITEMS) {
    const registrations = registry?.get(item.id);
    if (registry !== null && registrations === undefined) {
      continue;
    }
    const states = registrations ? [...registrations.values()] : [];
    const disabledReason = itemReason(item, states, settings);
    switch (item.kind) {
      case "toggle":
        rows.push({
          kind: "toggle",
          item,
          checked: item.read(settings),
          disabledReason,
        });
        break;
      case "choice":
        rows.push({
          kind: "choice",
          item,
          value: item.read(settings),
          options: item.options.map((option) => ({
            ...option,
            disabledReason: optionReason(option.value, states),
          })),
          disabledReason,
        });
        break;
    }
  }
  return rows;
}

/** The catalogue row of `id`. */
export function displayItem(id: DisplayItemId): DisplayItem {
  const item = DISPLAY_ITEMS.find((entry) => entry.id === id);
  if (item === undefined) {
    throw new Error(`Unknown Display row ${id}`);
  }
  return item;
}
