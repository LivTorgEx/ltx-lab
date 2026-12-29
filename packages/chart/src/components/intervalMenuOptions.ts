// The "Chart interval" menu of the top toolbar: the intervals the symbol's bars source has
// plus the custom ones, the starred row and the typed "Search or add" results. The chart has
// no seconds, tick or range intervals. The shapes match the kit `TimeframePicker` types; this
// file imports no kit code, so its test type-checks without the kit sources.

import { SIMULATION_DISABLED_REASON } from "../navigation/dateRanges";
import type { ChartSettings } from "../types/client/chart";

const MINUTE = 60;
const HOUR = 3_600;
const DAY = 86_400;
const WEEK = 604_800;

/**
 * One month, in TradingView's `timeframe.in_seconds` (2 628 003 s): month intervals never
 * equal a number of days or weeks.
 */
export const MONTH_SECONDS = 2_628_003;

/** Menu section of an interval; weeks and months are in Days, as TradingView shows them. */
export type IntervalGroup = "Minutes" | "Hours" | "Days";

type IntervalUnit = {
  seconds: number;
  suffix: string;
  singular: string;
  plural: string;
  group: IntervalGroup;
};

/** The smallest unit: every chart interval but months is whole minutes. */
const MINUTE_UNIT: IntervalUnit = {
  seconds: MINUTE,
  suffix: "m",
  singular: "minute",
  plural: "minutes",
  group: "Minutes",
};

/** Units from the largest to the smallest; an interval uses the largest dividing it exactly. */
const INTERVAL_UNITS: readonly IntervalUnit[] = [
  {
    seconds: MONTH_SECONDS,
    suffix: "M",
    singular: "month",
    plural: "months",
    group: "Days",
  },
  {
    seconds: WEEK,
    suffix: "W",
    singular: "week",
    plural: "weeks",
    group: "Days",
  },
  { seconds: DAY, suffix: "D", singular: "day", plural: "days", group: "Days" },
  {
    seconds: HOUR,
    suffix: "h",
    singular: "hour",
    plural: "hours",
    group: "Hours",
  },
  MINUTE_UNIT,
];

/** Why a typed interval cannot be added: the symbol's bars cannot build it. */
export const INTERVAL_UNAVAILABLE_REASON = "Not available for this market";

/** One menu entry (kit `TimeframePickerEntry`). */
export type IntervalEntry = {
  value: string;
  label: string;
  menuLabel?: string;
  disabled?: boolean;
  disabledReason?: string;
};

/** One interval of the menu (kit `TimeframePickerOption`). */
export type IntervalOption = IntervalEntry & { group: IntervalGroup };

/** A typed "Search or add" result (kit `TimeframePickerQueryOption`). */
export type IntervalQueryOption = IntervalEntry & { action: "pick" | "add" };

/** The interval lists of the chart settings the menu reads and changes. */
export type IntervalLists = Pick<
  ChartSettings,
  "favoriteTimeframes" | "customTimeframes" | "hiddenTimeframes"
>;

/** What the menu is built from. */
export type IntervalMenuInput = IntervalLists & {
  /** Timeframes (seconds) the provider has bars for. */
  supported: readonly number[];
  /** The chart's interval (`timeframe`). */
  current: number;
  /** Whether bars of an interval the provider lacks can be built from its bars. */
  canAggregate?: (seconds: number) => boolean;
  /** The Simulation's rule while a forecast is shown (`forecast.isTimeframeAllowed`). */
  isTimeframeAllowed?: (seconds: number) => boolean;
};

/** The chart settings the menu reads: the interval and its lists. */
export type IntervalSettings = IntervalLists & Pick<ChartSettings, "timeframe">;

/** The menu's rules; `undefined`: no aggregated intervals, no Simulation rule. */
export type IntervalRules = {
  canAggregate: IntervalMenuInput["canAggregate"];
  isTimeframeAllowed: IntervalMenuInput["isTimeframeAllowed"];
};

/** The menu intervals, ascending, and the starred ones shown in the toolbar. */
export type IntervalMenu = {
  options: IntervalOption[];
  favorites: string[];
};

/**
 * Whether the chart shows an interval: whole minutes (minutes, hours, days, weeks) or whole
 * months. The chart has no seconds intervals.
 */
export function isChartInterval(seconds: number): boolean {
  return (
    Number.isInteger(seconds) &&
    seconds > 0 &&
    (seconds % MINUTE === 0 || seconds % MONTH_SECONDS === 0)
  );
}

/** Distinct chart intervals (`isChartInterval`), ascending. */
export function normalizeIntervals(values: readonly number[]): number[] {
  return [...new Set(values.filter(isChartInterval))].sort((a, b) => a - b);
}

/** The largest unit dividing a chart interval; minutes for anything else (never shown). */
function unitOf(seconds: number): IntervalUnit {
  return (
    INTERVAL_UNITS.find((unit) => seconds % unit.seconds === 0) ?? MINUTE_UNIT
  );
}

/** The chip label: "15m", "4h", "1D", "1W", "3M". */
export function intervalLabel(seconds: number): string {
  const unit = unitOf(seconds);
  return `${seconds / unit.seconds}${unit.suffix}`;
}

/** The long label: "1 minute", "4 hours", "12 months". */
export function intervalMenuLabel(seconds: number): string {
  const unit = unitOf(seconds);
  const count = seconds / unit.seconds;
  return `${count} ${count === 1 ? unit.singular : unit.plural}`;
}

/** The menu section of an interval. */
export function intervalGroup(seconds: number): IntervalGroup {
  return unitOf(seconds).group;
}

/** The opaque picker value of an interval (its seconds). */
export function intervalValue(seconds: number): string {
  return String(seconds);
}

/** The interval of a picker value; `null` for a value that is not one. */
export function intervalOfValue(value: string): number | null {
  const seconds = Number(value);
  return isChartInterval(seconds) ? seconds : null;
}

/** The typed units; there is no seconds unit ("30s" is no interval of the chart). */
const TYPED_UNITS: Readonly<Record<string, number>> = {
  "": MINUTE,
  m: MINUTE,
  M: MONTH_SECONDS,
  h: HOUR,
  H: HOUR,
  d: DAY,
  D: DAY,
  w: WEEK,
  W: WEEK,
};

/**
 * The interval of typed text, as TradingView reads it: a count and a unit, "5m", "2h", "1D",
 * "1W", "3M" (capital M is months, a lower-case m minutes); a count alone is minutes. `null`
 * for anything else, seconds ("30s") included.
 */
export function parseIntervalText(text: string): number | null {
  const match = /^(\d+)\s*([a-zA-Z]?)$/.exec(text.trim());
  if (match === null) {
    return null;
  }
  const [, count = "", unitText = ""] = match;
  const unit = TYPED_UNITS[unitText];
  const amount = Number(count);
  if (unit === undefined || !Number.isSafeInteger(amount) || amount <= 0) {
    return null;
  }
  return amount * unit;
}

/** Intervals the chart can show: the provider's, and those its bars build. */
function buildable(
  input: Pick<IntervalMenuInput, "supported" | "canAggregate">,
  seconds: number
): boolean {
  return (
    input.supported.includes(seconds) ||
    (input.canAggregate?.(seconds) ?? false)
  );
}

/** The entry of an interval, disabled when the Simulation rule rejects it. */
function intervalEntry(
  seconds: number,
  isTimeframeAllowed: IntervalMenuInput["isTimeframeAllowed"]
): IntervalEntry {
  const rejected =
    isTimeframeAllowed !== undefined && !isTimeframeAllowed(seconds);
  return {
    value: intervalValue(seconds),
    label: intervalLabel(seconds),
    menuLabel: intervalMenuLabel(seconds),
    ...(rejected
      ? { disabled: true, disabledReason: SIMULATION_DISABLED_REASON }
      : {}),
  };
}

/**
 * The menu: the provider's intervals and the custom ones the chart can show (the provider
 * has it, or `canAggregate` builds it), without the hidden ones and without seconds; the
 * current interval always stays. The starred row is the stored favourites among those. With
 * `isTimeframeAllowed` the entries it rejects are disabled with "Not available in Simulation".
 */
export function intervalMenu(input: IntervalMenuInput): IntervalMenu {
  const shown = normalizeIntervals([
    ...input.supported,
    ...input.customTimeframes,
  ]).filter(
    (seconds) =>
      buildable(input, seconds) && !input.hiddenTimeframes.includes(seconds)
  );
  const values = normalizeIntervals(
    buildable(input, input.current) ? [...shown, input.current] : shown
  );
  const options = values.map(
    (seconds): IntervalOption => ({
      ...intervalEntry(seconds, input.isTimeframeAllowed),
      group: intervalGroup(seconds),
    })
  );
  const favorites = normalizeIntervals(input.favoriteTimeframes)
    .filter((seconds) => shown.includes(seconds))
    .map(intervalValue);
  return { options, favorites };
}

/** The menu input of a chart: its settings, its source's timeframes and the menu's rules. */
export function intervalMenuInput(
  settings: IntervalSettings,
  supportedTimeframes: readonly number[],
  { canAggregate, isTimeframeAllowed }: IntervalRules
): IntervalMenuInput {
  return {
    supported: normalizeIntervals(supportedTimeframes),
    current: settings.timeframe,
    favoriteTimeframes: settings.favoriteTimeframes,
    customTimeframes: settings.customTimeframes,
    hiddenTimeframes: settings.hiddenTimeframes,
    ...(canAggregate === undefined ? {} : { canAggregate }),
    ...(isTimeframeAllowed === undefined ? {} : { isTimeframeAllowed }),
  };
}

/**
 * Whether the interval control shows anything: an interval of its menu. Before a market is
 * picked it has none; the top toolbar then leaves out the control and the separator before it.
 */
export function intervalControlShown(input: IntervalMenuInput): boolean {
  return intervalMenu(input).options.length > 0;
}

/**
 * The typed "Search or add" results: nothing when the text is no interval or the menu lists
 * it, else one entry. A hidden interval is opened (`pick`; `pickInterval` puts it back on the
 * list); another interval the chart can build is added (`add`). One it cannot build is a
 * disabled `add` with the reason.
 */
export function intervalQueryOptions(
  query: string,
  input: IntervalMenuInput
): IntervalQueryOption[] {
  const seconds = parseIntervalText(query);
  if (seconds === null) {
    return [];
  }
  const entry = intervalEntry(seconds, input.isTimeframeAllowed);
  if (!buildable(input, seconds)) {
    return [
      {
        ...entry,
        action: "add",
        disabled: true,
        disabledReason: INTERVAL_UNAVAILABLE_REASON,
      },
    ];
  }
  const listed = intervalMenu(input).options.some(
    (option) => option.value === entry.value
  );
  if (listed) {
    return [];
  }
  return [
    {
      ...entry,
      action: input.hiddenTimeframes.includes(seconds) ? "pick" : "add",
    },
  ];
}

/**
 * The settings after picking an interval: its `timeframe`. A hidden interval is picked only as
 * its typed result; picking it also puts it back on the list, as "Add" does.
 */
export function pickInterval(
  lists: IntervalLists,
  seconds: number,
  supported: readonly number[]
): Partial<IntervalSettings> {
  return lists.hiddenTimeframes.includes(seconds)
    ? { ...addInterval(lists, seconds, supported), timeframe: seconds }
    : { timeframe: seconds };
}

/**
 * The lists after "Add" of a typed interval: a hidden interval is shown again; any other is
 * kept in `customTimeframes` unless it is a provider interval. A seconds interval is refused
 * (the lists stay).
 */
export function addInterval(
  lists: IntervalLists,
  seconds: number,
  supported: readonly number[]
): IntervalLists {
  if (!isChartInterval(seconds)) {
    return lists;
  }
  if (lists.hiddenTimeframes.includes(seconds)) {
    return {
      ...lists,
      hiddenTimeframes: lists.hiddenTimeframes.filter(
        (value) => value !== seconds
      ),
    };
  }
  return supported.includes(seconds)
    ? lists
    : {
        ...lists,
        customTimeframes: normalizeIntervals([
          ...lists.customTimeframes,
          seconds,
        ]),
      };
}

/**
 * The lists after an edit-mode remove: a custom interval is deleted from `customTimeframes`
 * (and its star); a provider interval is hidden.
 */
export function removeInterval(
  lists: IntervalLists,
  seconds: number,
  supported: readonly number[]
): IntervalLists {
  const custom = lists.customTimeframes.includes(seconds);
  const offered = supported.includes(seconds);
  return {
    favoriteTimeframes:
      custom && !offered
        ? lists.favoriteTimeframes.filter((value) => value !== seconds)
        : lists.favoriteTimeframes,
    customTimeframes: custom
      ? lists.customTimeframes.filter((value) => value !== seconds)
      : lists.customTimeframes,
    hiddenTimeframes: offered
      ? normalizeIntervals([...lists.hiddenTimeframes, seconds])
      : lists.hiddenTimeframes,
  };
}

/**
 * The stored favourites after the menu stars changed: the stars of intervals the menu does
 * not show (other symbols, hidden ones) stay, the shown ones are `picked`.
 */
export function mergeIntervalFavorites(
  stored: readonly number[],
  shown: readonly IntervalOption[],
  picked: readonly string[]
): number[] {
  const shownValues = shown.map((option) => option.value);
  return normalizeIntervals([
    ...stored.filter(
      (seconds) => !shownValues.includes(intervalValue(seconds))
    ),
    ...picked.flatMap((value) => {
      const seconds = intervalOfValue(value);
      return seconds === null ? [] : [seconds];
    }),
  ]);
}
