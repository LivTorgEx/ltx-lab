// The Inputs tab of the indicator settings dialog: one table of the input names of every
// indicator template, in `calcParams` order. TradingView's documented input names for the
// built-ins it has, the engine's `ta.*` parameter names for our own indicators; an
// indicator in neither keeps "Parameter n".
import {
  AUTO_FIB_LEVELS,
  AUTO_PITCHFORK_LEVELS,
  CALENDAR_PERIODS,
  KELTNER_BANDS_STYLES,
  MOVING_AVERAGE_TYPES,
  MULTI_TIME_PERIOD_CALCULATIONS,
  PITCHFORK_TYPES,
  PIVOT_POINT_LEVEL_NAMES,
  PIVOT_POINT_TIMEFRAMES,
  PIVOT_POINT_TYPES,
  PRICE_OSCILLATOR_MA_TYPES,
  PRICE_SOURCES,
  SMOOTHING_TYPES,
  TRADING_SESSIONS,
  VWAP_ANCHORS,
} from "@ltx-lab/ta";

import type {
  DrawingField,
  DrawingFieldPath,
} from "../drawings/settings/fieldTypes";
import type { JsonObject } from "../types/client/json";

/**
 * One input of an indicator, stored at its position of `calcParams`: a number, a choice
 * (stored as the index of its option) or a switch (stored as 1 / 0).
 */
export type IndicatorInput = (
  | {
      kind: "number";
      integer: boolean;
      min?: number;
      max?: number;
      step?: number;
      /** Shown after the input ("%", "s"). */
      unit?: string;
    }
  | { kind: "choice"; options: readonly string[] }
  | { kind: "toggle" }
) & {
  label: string;
  /** Heading of the inputs' section; consecutive inputs of one section share it. */
  section?: string;
  /**
   * `false`: the legend row leaves the input out of its inputs. TradingView shows it only in
   * the Data Window (`display = display.data_window`), not in the status line. Missing: shown.
   */
  statusLine?: boolean;
};

/** The inputs of a template whose number of inputs follows its `calcParams` (MA lines). */
type RepeatedInputs = (count: number) => IndicatorInput[];

/** The inputs of one template: a fixed list, or one per calc param. */
type TemplateInputs = readonly IndicatorInput[] | RepeatedInputs;

// ---------------------------------------------------------------------------------------------
// Input kinds
// ---------------------------------------------------------------------------------------------

/** A whole number of bars (a length or a period). */
function length(label = "Length", min = 1): IndicatorInput {
  return { kind: "number", label, integer: true, min };
}

/** A whole number of bars a series is moved by (negative: to the left). */
function offset(label = "Offset"): IndicatorInput {
  return { kind: "number", label, integer: true };
}

/** A number with decimals (a multiplier, a factor, a level). */
function decimal(label: string, min?: number, step = 0.1): IndicatorInput {
  return {
    kind: "number",
    label,
    integer: false,
    step,
    ...(min === undefined ? {} : { min }),
  };
}

/** A percentage from 0 to 100. */
function percent(label: string, integer = false): IndicatorInput {
  return { kind: "number", label, integer, min: 0, max: 100, unit: "%" };
}

/** A duration in seconds. */
function seconds(label: string): IndicatorInput {
  return { kind: "number", label, integer: true, min: 1, unit: "s" };
}

function toggle(label: string): IndicatorInput {
  return { kind: "toggle", label };
}

function choice(label: string, options: readonly string[]): IndicatorInput {
  return { kind: "choice", label, options };
}

/** A "Source" input: the index of `PRICE_SOURCES` (TradingView's source names). */
function source(label = "Source"): IndicatorInput {
  return choice(label, PRICE_SOURCES);
}

function inSection(
  section: string,
  inputs: readonly IndicatorInput[]
): IndicatorInput[] {
  return inputs.map((input) => ({ ...input, section }));
}

/** `inputs` that TradingView shows only in the Data Window: the legend row leaves them out. */
function dataWindowOnly(inputs: readonly IndicatorInput[]): IndicatorInput[] {
  return inputs.map((input) => ({ ...input, statusLine: false }));
}

/** One length per line, "Length #1"…, or "Length" for a single line. */
function lengths(label: string): RepeatedInputs {
  return (count) =>
    Array.from({ length: count }, (_, index) =>
      length(count === 1 ? label : `${label} #${index + 1}`)
    );
}

/** Each level of a level list as its switch and its value, in the list's order. */
function levelInputs(count: number): IndicatorInput[] {
  return inSection(
    "Levels",
    Array.from({ length: count }, (_, index) => [
      toggle(`Level ${index + 1}`),
      decimal(`Level ${index + 1} value`, undefined, 0.001),
    ]).flat()
  );
}

// ---------------------------------------------------------------------------------------------
// Option labels (in the order the registrations decode them)
// ---------------------------------------------------------------------------------------------

/** `CALENDAR_PERIODS` as TradingView's anchor and timeframe inputs name them (TradingView docs). */
const CALENDAR_PERIOD_LABELS: Readonly<
  Record<(typeof CALENDAR_PERIODS)[number], string>
> = {
  day: "1D",
  week: "1W",
  month: "1M",
  quarter: "3M",
  year: "12M",
};

const PIVOT_TYPE_LABELS: Readonly<
  Record<(typeof PIVOT_POINT_TYPES)[number], string>
> = {
  traditional: "Traditional",
  fibonacci: "Fibonacci",
  woodie: "Woodie",
  classic: "Classic",
  dm: "DM",
  camarilla: "Camarilla",
};

const PIVOT_TIMEFRAME_LABELS: Readonly<
  Record<(typeof PIVOT_POINT_TIMEFRAMES)[number], string>
> = {
  auto: "Auto",
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
  biyearly: "Biyearly",
  triyearly: "Triyearly",
  quinquennially: "Quinquennially",
  decennially: "Decennially",
};

const PITCHFORK_TYPE_LABELS: Readonly<
  Record<(typeof PITCHFORK_TYPES)[number], string>
> = {
  original: "Original",
  schiff: "Schiff",
  modifiedSchiff: "Modified Schiff",
  inside: "Inside",
};

const MULTI_TIME_PERIOD_CALCULATION_LABELS: Readonly<
  Record<(typeof MULTI_TIME_PERIOD_CALCULATIONS)[number], string>
> = {
  highLow: "High-Low",
  openClose: "Open-Close",
  ohlc: "OHLC",
  trueRange: "True range",
};

const ANCHOR_PERIODS = CALENDAR_PERIODS.map(
  (period) => CALENDAR_PERIOD_LABELS[period]
);

/** Auto fib "Extend" (`fibLevelLines.ts`). */
const LINE_EXTENDS = ["None", "Left", "Right", "Both"];

const LEVEL_FORMATS = ["Values", "Percent"];

const LEFT_RIGHT = ["Left", "Right"];

const HORIZONTAL_POSITIONS = ["Left", "Center", "Right"];

const VERTICAL_POSITIONS = ["Top", "Middle", "Bottom"];

/** "Multi-time period charts" timeframes (its registration's `TIMEFRAMES`). */
const MULTI_TIME_PERIODS = [
  "1m",
  "3m",
  "5m",
  "15m",
  "30m",
  "45m",
  "1h",
  "2h",
  "3h",
  "4h",
  ...ANCHOR_PERIODS,
];

/** Technical ratings "Rating is based on" (its registration's `SIGNALS`). */
const RATING_SIGNALS = ["MAs", "Oscillators", "All"];

/** Technical ratings MTF timeframes (its registration's `MTF_TIMEFRAMES`). */
const RATING_TIMEFRAMES = ["1h", "4h", "1D", "1W", "1M"];

/** Technical ratings table "Size" (its registration's `TEXT_SIZES`). */
const TABLE_SIZES = ["Tiny", "Small", "Normal", "Large", "Huge", "Auto"];

/** Volume profile "Rows layout", "Volume" and "Placement" (`volumeProfiles.ts`). */
const ROWS_LAYOUTS = ["Number of rows", "Ticks per row"];
const PROFILE_VOLUMES = ["Up/Down", "Total", "Delta"];
const PROFILE_PERIOD_UNITS = ["Bar", "Minute", "Hour", "Day", "Week", "Month"];
const PROFILE_ANCHORS = [
  "Auto",
  "Highest high",
  "Lowest low",
  "Highest volume",
  "Session",
  "Week",
  "Month",
  "Quarter",
  "Year",
  "Decade",
  "Century",
];
const TPO_PERIODS = ["Day", "Week", "Month"];

const BANDS_MODES = ["Standard deviation", "Percentage"];

// ---------------------------------------------------------------------------------------------
// Shared input groups
// ---------------------------------------------------------------------------------------------

/** The display inputs of the auto fib indicators, after their own (`fibLevelOptions`). */
const FIB_DISPLAY: readonly IndicatorInput[] = [
  choice("Extend", LINE_EXTENDS),
  toggle("Show prices"),
  toggle("Show levels"),
  choice("Levels format", LEVEL_FORMATS),
  choice("Labels position", LEFT_RIGHT),
  percent("Background transparency", true),
];

const PROFILE_ROWS: readonly IndicatorInput[] = [
  choice("Rows layout", ROWS_LAYOUTS),
  length("Row size"),
];

const PROFILE_VOLUME: readonly IndicatorInput[] = [
  choice("Volume", PROFILE_VOLUMES),
  percent("Value area volume"),
];

const PROFILE_EXTENDS: readonly IndicatorInput[] = [
  toggle("Extend POC right"),
  toggle("Extend VAH right"),
  toggle("Extend VAL right"),
];

const PROFILE_DEVELOPING: readonly IndicatorInput[] = [
  toggle("Developing POC"),
  toggle("Developing VA"),
];

const PROFILE_BOX: readonly IndicatorInput[] = [
  percent("Width"),
  choice("Placement", LEFT_RIGHT),
];

const SMOOTHING: readonly IndicatorInput[] = inSection("Smoothing", [
  choice("Type", SMOOTHING_TYPES),
  length("Length"),
  decimal("BB StdDev", 0.001),
]);

const TABLE_BOX: readonly IndicatorInput[] = [
  percent("Table width"),
  percent("Table height"),
];

// ---------------------------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------------------------

const INDICATOR_INPUTS: ReadonlyMap<string, TemplateInputs> = new Map<
  string,
  TemplateInputs
>([
  // The engine's built-ins that TradingView has too (TradingView docs).
  ["MA", lengths("Length")],
  ["EMA", lengths("Length")],
  ["BOLL", [length(), decimal("StdDev", 0.001)]],
  [
    "MACD",
    [length("Fast length"), length("Slow length"), length("Signal smoothing")],
  ],
  ["RSI", lengths("RSI length")],
  ["CCI", [length()]],
  ["DMI", [length("DI length"), length("ADX smoothing")]],
  [
    "SAR",
    [decimal("Start", 0), decimal("Increment", 0), decimal("Max value", 0)],
  ],
  ["VOL", lengths("MA length")],
  ["WR", lengths("Length")],
  ["TRIX", [length()]],
  ["EMV", [length()]],
  ["MTM", [length()]],
  ["ROC", [length()]],
  // The chart's own indicators: TradingView's names where it has the same built-in, else the
  // engine's `ta.*` parameter names.
  ["LTE_SMA", [length()]],
  ["LTE_RSI", [length("RSI length")]],
  ["RMA", [length()]],
  ["LSMA", [length()]],
  ["MFI", [length()]],
  ["ATR", [length()]],
  ["SMI", [length("%K length"), length("%D length"), length("EMA length")]],
  [
    "Stochastic",
    [length("%K length"), length("%K smoothing"), length("%D smoothing")],
  ],
  ["SuperTrend", [length("ATR length"), decimal("Factor", 0)]],
  ["ZigZag", [decimal("Deviation", 0), length("Depth", 2)]],
  ["ZigZagLine", [decimal("Deviation", 0), length("Depth", 2)]],
  [
    "pSAR",
    [
      decimal("Start", 0, 0.01),
      decimal("Increment", 0, 0.01),
      decimal("Max value", 0, 0.01),
    ],
  ],
  ["NATR", [length("Period")]],
  ["CE", [length("Period"), decimal("Multiplier", 0)]],
  ["EMACross", [length("Fast"), length("Slow")]],
  ["MRC", [length("Period")]],
  ["VOL_GD", [length("Period")]],
  // TradingView's built-in Technicals (the registrations' "Inputs" lists).
  ["24-hour volume", [source("Price source")]],
  ["Accumulation/distribution", []],
  ["Advance-decline ratio (bars)", [length()]],
  ["All-time high/low", []],
  [
    "Arnaud Legoux moving average",
    [length(), decimal("Offset", 0, 0.01), decimal("Sigma", 0)],
  ],
  ["Aroon", [length()]],
  ["Aroon oscillator", [length()]],
  // TradingView's status line shows only Depth (and Deviation): Reverse, the display inputs
  // and the levels are `display = display.data_window` in its Auto fib scripts.
  [
    "Auto fib extension",
    [
      length("Depth", 2),
      ...dataWindowOnly([
        toggle("Reverse"),
        ...FIB_DISPLAY,
        ...levelInputs(AUTO_FIB_LEVELS.length),
      ]),
    ],
  ],
  [
    "Auto fib retracement",
    [
      decimal("Deviation", 0),
      length("Depth", 2),
      ...dataWindowOnly([
        toggle("Reverse"),
        ...FIB_DISPLAY,
        ...levelInputs(AUTO_FIB_LEVELS.length),
      ]),
    ],
  ],
  [
    "Auto pitchfork",
    [
      length("Depth", 2),
      choice(
        "Type",
        PITCHFORK_TYPES.map((type) => PITCHFORK_TYPE_LABELS[type])
      ),
      percent("Background transparency", true),
      toggle("Extend left"),
      ...levelInputs(AUTO_PITCHFORK_LEVELS.length),
    ],
  ],
  ["Average daily range", [length()]],
  ["Average directional index", [length("ADX smoothing"), length("DI length")]],
  [
    "BBTrend",
    [
      length("Short BB length"),
      length("Long BB length"),
      decimal("StdDev", 0.001),
    ],
  ],
  ["Balance of power", []],
  [
    "Bollinger BandWidth",
    [
      length(),
      source(),
      decimal("StdDev", 0.001),
      length("Highest expansion length"),
      length("Lowest contraction length"),
    ],
  ],
  ["Bollinger Bands %b", [length(), source(), decimal("StdDev", 0.001)]],
  ["Bollinger Bars", []],
  ["Bull bear power", [length()]],
  ["Chaikin money flow", [length()]],
  ["Chaikin oscillator", [length("Fast length"), length("Slow length")]],
  [
    "Chande Kroll stop",
    [
      length("ATR length"),
      decimal("ATR coefficient", 0),
      length("Stop length"),
    ],
  ],
  ["Chande momentum oscillator", [length(), source()]],
  ["Chop zone", []],
  ["Choppiness index", [length(), offset()]],
  [
    "Connors RSI",
    [length("RSI length"), length("UpDown length"), length("ROC length")],
  ],
  [
    "Coppock curve",
    [
      length("WMA length"),
      length("Long RoC length"),
      length("Short RoC length"),
    ],
  ],
  ["Correlation coefficient", [source(), length()]],
  [
    "Cumulative volume delta",
    [
      choice("Anchor period", ANCHOR_PERIODS),
      toggle("Use custom timeframe"),
      seconds("Timeframe"),
    ],
  ],
  ["Detrended price oscillator", [length(), toggle("Centered")]],
  ["Donchian channels", [length(), offset()]],
  ["Double exponential moving average", [length(), source()]],
  ["Elder's force index", [length()]],
  [
    "Envelope",
    [length(), decimal("Percent", 0), source(), toggle("Exponential")],
  ],
  ["Fisher transform", [length()]],
  [
    "Gaps",
    [
      toggle("Close gaps partially"),
      length("Max number of gaps"),
      percent("Minimal deviation"),
      toggle("Limit max gap trail length"),
      length("Max gap trail length (bars)"),
    ],
  ],
  ["Historical volatility", [length()]],
  ["Hull moving average", [length(), source()]],
  [
    "Ichimoku cloud",
    [
      length("Conversion line length"),
      length("Base line length"),
      length("Leading span B length"),
      length("Lagging span"),
    ],
  ],
  [
    "Kaufman's adaptive moving average",
    [
      source(),
      length("ER length"),
      length("Fast length"),
      length("Slow length"),
    ],
  ],
  [
    "Keltner channels",
    [
      length(),
      decimal("Multiplier", 0),
      source(),
      toggle("Use exponential MA"),
      choice("Bands style", KELTNER_BANDS_STYLES),
      length("ATR length"),
    ],
  ],
  ["Klinger oscillator", []],
  [
    "Know sure thing",
    [
      length("ROC length #1"),
      length("ROC length #2"),
      length("ROC length #3"),
      length("ROC length #4"),
      length("SMA length #1"),
      length("SMA length #2"),
      length("SMA length #3"),
      length("SMA length #4"),
      length("Signal line length"),
    ],
  ],
  [
    "Linear regression channel",
    [
      length(),
      source(),
      toggle("Upper deviation"),
      decimal("Upper multiplier", 0),
      toggle("Lower deviation"),
      decimal("Lower multiplier", 0),
      toggle("Show Pearson's R"),
      toggle("Extend lines left"),
      toggle("Extend lines right"),
    ],
  ],
  ["Mass index", [length()]],
  ["McGinley dynamic", [length()]],
  [
    "Median",
    [
      source("Median source"),
      length("Median length"),
      length("ATR length"),
      decimal("ATR multiplier", 0),
    ],
  ],
  ["Moon phases", []],
  [
    "Moving average crossover",
    [length("Short MA length"), length("Long MA length")],
  ],
  [
    "Moving average ribbon",
    [1, 2, 3, 4].flatMap((line) =>
      inSection(`MA #${line}`, [
        choice(`MA #${line} type`, MOVING_AVERAGE_TYPES),
        source(`MA #${line} source`),
        length(`MA #${line} length`),
      ])
    ),
  ],
  [
    "Multi-time period charts",
    [
      toggle("Auto-timeframe"),
      choice("Timeframe", MULTI_TIME_PERIODS),
      choice(
        "Calculation",
        MULTI_TIME_PERIOD_CALCULATIONS.map(
          (calculation) => MULTI_TIME_PERIOD_CALCULATION_LABELS[calculation]
        )
      ),
      toggle("Display Heikin Ashi values"),
    ],
  ],
  ["Negative volume index", [length("EMA length")]],
  ["Net volume", []],
  [
    "Percentage volume oscillator",
    [
      length("Fast length"),
      length("Slow length"),
      length("Signal length"),
      choice("Oscillator MA type", PRICE_OSCILLATOR_MA_TYPES),
      choice("Signal MA type", PRICE_OSCILLATOR_MA_TYPES),
    ],
  ],
  [
    "Performance",
    [
      toggle("Include chart symbol"),
      decimal("Color intensity cutoff (%)", 0),
      choice("Table horizontal position", HORIZONTAL_POSITIONS),
      choice("Table vertical position", VERTICAL_POSITIONS),
      ...TABLE_BOX,
    ],
  ],
  [
    "Pivot points high low",
    [
      length("Pivot high left"),
      length("Pivot high right"),
      length("Pivot low left"),
      length("Pivot low right"),
    ],
  ],
  [
    "Pivot points standard",
    [
      choice(
        "Type",
        PIVOT_POINT_TYPES.map((type) => PIVOT_TYPE_LABELS[type])
      ),
      choice(
        "Pivots timeframe",
        PIVOT_POINT_TIMEFRAMES.map(
          (timeframe) => PIVOT_TIMEFRAME_LABELS[timeframe]
        )
      ),
      length("Number of pivots back"),
      toggle("Show labels"),
      toggle("Show prices"),
      choice("Labels position", LEFT_RIGHT),
      length("Line width"),
      ...inSection(
        "Levels",
        PIVOT_POINT_LEVEL_NAMES.map((level) => toggle(level))
      ),
    ],
  ],
  ["Positive volume index", [length("EMA length")]],
  [
    "Price momentum oscillator",
    [source(), length("Length 1"), length("Length 2"), length("Signal length")],
  ],
  [
    "Price oscillator",
    [
      source(),
      length("Fast length"),
      length("Slow length"),
      length("Signal length"),
      choice("Oscillator MA type", PRICE_OSCILLATOR_MA_TYPES),
      choice("Signal MA type", PRICE_OSCILLATOR_MA_TYPES),
    ],
  ],
  [
    "Pring's special K",
    [source(), length("Signal length 1"), length("Signal length 2")],
  ],
  [
    "RCI ribbon",
    [
      source(),
      length("Short RCI length"),
      length("Middle RCI length"),
      length("Long RCI length"),
    ],
  ],
  [
    "RSI divergence indicator",
    [
      length("RSI period"),
      source("RSI source"),
      length("Pivot lookback right"),
      length("Pivot lookback left"),
      length("Max of lookback range"),
      length("Min of lookback range"),
      toggle("Plot bullish"),
      toggle("Plot hidden bullish"),
      toggle("Plot bearish"),
      toggle("Plot hidden bearish"),
    ],
  ],
  ["Rank correlation index", [source(), length("RCI length"), ...SMOOTHING]],
  ["Relative vigor index", [length(), offset()]],
  ["Relative volatility index", [length(), offset(), ...SMOOTHING]],
  [
    "Rob Booker — Ziv ghost pivots",
    [
      toggle("Show next 4 HR pivot"),
      toggle("Show next day (8 HR) pivot"),
      toggle("Show next week pivot"),
      toggle("Show next month pivot"),
    ],
  ],
  ["Rolling-period high/low", [length(), choice("Timeframe", ANCHOR_PERIODS)]],
  [
    "SMI ergodic indicator",
    [
      length("Long length"),
      length("Short length"),
      length("Signal line length"),
    ],
  ],
  [
    "SMI ergodic oscillator",
    [
      length("Long length"),
      length("Short length"),
      length("Signal line length"),
    ],
  ],
  [
    "Seasonality",
    [
      length("Starting year"),
      decimal("Color intensity cutoff (%)", 0),
      choice("Table position", HORIZONTAL_POSITIONS),
      ...TABLE_BOX,
      toggle("Show averages"),
      toggle("Show standard deviation"),
      toggle("Show percent positive"),
    ],
  ],
  [
    "Seasonality projection",
    [length("Starting year"), decimal("Color intensity cutoff (%)", 0)],
  ],
  ["Smoothed moving average", [length(), source()]],
  [
    "Stochastic RSI",
    [
      length("K"),
      length("D"),
      length("RSI length"),
      length("Stochastic length"),
      source("RSI source"),
    ],
  ],
  [
    "Technical ratings",
    [
      choice("Rating is based on", RATING_SIGNALS),
      ...RATING_TIMEFRAMES.map((timeframe, index) =>
        toggle(`MTF #${index + 1} (${timeframe})`)
      ),
      choice("Size", TABLE_SIZES),
      choice("Vertical position", VERTICAL_POSITIONS),
      choice("Horizontal position", HORIZONTAL_POSITIONS),
    ],
  ],
  [
    "Time-weighted average price",
    [choice("Anchor period", ANCHOR_PERIODS), source(), offset()],
  ],
  [
    "Trading sessions",
    [
      toggle("Show session names"),
      toggle("Draw session open and close lines"),
      toggle("Show tick range for each session"),
      toggle("Show average price per session"),
      ...inSection(
        "Sessions",
        TRADING_SESSIONS.map((session) => toggle(session.name))
      ),
    ],
  ],
  ["Trend strength index", [length()]],
  ["Triple exponential moving average", [length()]],
  [
    "True strength index",
    [length("Long length"), length("Short length"), length("Signal length")],
  ],
  ["Ulcer index", [source(), length()]],
  [
    "Ultimate oscillator",
    [length("Fast length"), length("Middle length"), length("Slow length")],
  ],
  ["Up/down volume", []],
  ["Visible average price", [source()]],
  ["Volatility stop", [length(), source(), decimal("Multiplier", 0)]],
  ["Volume delta", [toggle("Use custom timeframe"), seconds("Timeframe")]],
  [
    "Volume-weighted average price",
    [
      toggle("Hide VWAP on 1D or above"),
      choice("Anchor period", VWAP_ANCHORS),
      source(),
      offset(),
      ...inSection("Bands", [
        choice("Bands calculation mode", BANDS_MODES),
        toggle("Band #1"),
        decimal("Bands multiplier #1", 0),
        toggle("Band #2"),
        decimal("Bands multiplier #2", 0),
        toggle("Band #3"),
        decimal("Bands multiplier #3", 0),
      ]),
    ],
  ],
  ["Volume-weighted moving average", [length(), source(), offset()]],
  ["Vortex indicator", [length()]],
  ["Weighted moving average", [length(), source(), offset()]],
  [
    "Williams alligator",
    [
      length("Jaw length"),
      length("Teeth length"),
      length("Lips length"),
      offset("Jaw offset"),
      offset("Teeth offset"),
      offset("Lips offset"),
    ],
  ],
  ["Williams fractal", [length("Periods")]],
  ["Woodies CCI", [length("CCI turbo length"), length("CCI 14 length")]],
  // The volume profile indicators.
  [
    "Visible range volume profile",
    [...PROFILE_ROWS, ...PROFILE_VOLUME, ...PROFILE_BOX],
  ],
  [
    "Session volume profile",
    [
      ...PROFILE_ROWS,
      ...PROFILE_VOLUME,
      ...PROFILE_EXTENDS,
      ...PROFILE_DEVELOPING,
    ],
  ],
  ["Session volume profile HD", [...PROFILE_VOLUME, ...PROFILE_EXTENDS]],
  [
    "Periodic volume profile",
    [
      length("Period"),
      choice("Period unit", PROFILE_PERIOD_UNITS),
      ...PROFILE_ROWS,
      ...PROFILE_VOLUME,
      ...PROFILE_EXTENDS,
      ...PROFILE_DEVELOPING,
    ],
  ],
  [
    "Auto anchored volume profile",
    [
      choice("Anchor period", PROFILE_ANCHORS),
      length(),
      ...PROFILE_ROWS,
      ...PROFILE_VOLUME,
      ...PROFILE_BOX,
      ...PROFILE_DEVELOPING,
    ],
  ],
  [
    "Time price opportunity",
    [
      choice("Period", TPO_PERIODS),
      length("Periods"),
      seconds("Block size"),
      length("Ticks per row", 0),
      percent("Value area"),
      length("Initial balance blocks"),
      toggle("Volume profile"),
      toggle("Expand blocks"),
    ],
  ],
]);

/** An input of an indicator the table does not name: "Parameter n", a number. */
function unnamedInput(index: number): IndicatorInput {
  return { kind: "number", label: `Parameter ${index + 1}`, integer: false };
}

/**
 * The inputs of `count` calc params of the template `name`, in `calcParams` order. A template
 * or a position the table does not name gets "Parameter n".
 */
export function indicatorInputs(name: string, count: number): IndicatorInput[] {
  const spec = INDICATOR_INPUTS.get(name);
  const named =
    spec === undefined ? [] : typeof spec === "function" ? spec(count) : spec;
  return Array.from(
    { length: count },
    (_, index) => named[index] ?? unnamedInput(index)
  );
}

/** Whether the table names every input of `count` calc params of the template `name`. */
export function indicatorInputsNamed(name: string, count: number): boolean {
  const spec = INDICATOR_INPUTS.get(name);
  if (spec === undefined) {
    return count === 0;
  }
  return (typeof spec === "function" ? spec(count) : spec).length >= count;
}

/** The field key of the input at `index` (the Inputs tab's values). */
function inputKey(index: number): string {
  return `input${index}`;
}

/** The Inputs tab fields of `inputs` (the generic field controls of the drawing dialog). */
export function indicatorInputFields(
  inputs: readonly IndicatorInput[]
): DrawingField[] {
  return inputs.map((input, index): DrawingField => {
    const path: DrawingFieldPath = [inputKey(index)];
    const base = {
      path,
      label: input.label,
      ...(input.section === undefined ? {} : { section: input.section }),
    };
    switch (input.kind) {
      case "number":
        return {
          ...base,
          kind: "number",
          integer: input.integer,
          ...(input.min === undefined ? {} : { min: input.min }),
          ...(input.max === undefined ? {} : { max: input.max }),
          ...(input.step === undefined
            ? input.integer
              ? { step: 1 }
              : {}
            : { step: input.step }),
          ...(input.unit === undefined ? {} : { unit: input.unit }),
        };
      case "choice":
        return {
          ...base,
          kind: "choice",
          options: input.options.map((label, value) => ({ value, label })),
        };
      case "toggle":
        return { ...base, kind: "toggle" };
    }
  });
}

/** The Inputs tab values of `calcParams`: numbers, choice indexes and switches. */
export function indicatorInputValues(
  inputs: readonly IndicatorInput[],
  calcParams: readonly number[]
): JsonObject {
  const values: JsonObject = {};
  inputs.forEach((input, index) => {
    const param = calcParams[index] ?? 0;
    switch (input.kind) {
      case "number":
        values[inputKey(index)] = param;
        break;
      case "choice":
        values[inputKey(index)] = choiceIndex(input.options, param);
        break;
      case "toggle":
        values[inputKey(index)] = param !== 0;
        break;
    }
  });
  return values;
}

/** The option a choice stored as `param` selects in the Inputs tab: its index, in range. */
function choiceIndex(options: readonly string[], param: number): number {
  return Math.min(
    Math.max(0, Math.floor(param)),
    Math.max(0, options.length - 1)
  );
}

/**
 * The calc param `param` of `input` as the legend writes it: a choice by the name of the
 * option the Inputs tab selects, a number or a switch as stored.
 */
export function indicatorInputText(
  input: IndicatorInput,
  param: number
): string {
  switch (input.kind) {
    case "choice":
      return input.options[choiceIndex(input.options, param)] ?? String(param);
    case "number":
    case "toggle":
      return String(param);
  }
}

/**
 * The `calcParams` of the Inputs tab `values`: a number as typed, a choice as its index, a
 * switch as 1 / 0. A value that is missing or of another type keeps `previous`.
 */
export function indicatorInputCalcParams(
  inputs: readonly IndicatorInput[],
  values: JsonObject,
  previous: readonly number[]
): number[] {
  return inputs.map((input, index) => {
    const value = values[inputKey(index)];
    const kept = previous[index] ?? 0;
    switch (input.kind) {
      case "number":
      case "choice":
        return typeof value === "number" && Number.isFinite(value)
          ? value
          : kept;
      case "toggle":
        return typeof value === "boolean" ? (value ? 1 : 0) : kept;
    }
  });
}
