import { CHART_TYPE_LABELS } from "../display/chartType";
import {
  CHART_LINE_WIDTHS,
  type ChartBoxSize,
  type ChartCandlePart,
  type ChartCandleTypeStyle,
  type ChartColoredPart,
  type ChartLineStyle,
  type ChartLineWidth,
  type ChartPercentLevel,
  type ChartPriceSource,
  type ChartProjectionColors,
  type ChartRowSize,
  type ChartSeriesLine,
  type ChartSessionProfileTypeStyle,
  type ChartTpoTypeStyle,
  type ChartType,
  type ChartTypeStyles,
} from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import { PRICE_SOURCE_OPTIONS } from "./priceSource";

/** The chart type settings after one field changed; the input is never changed. */
type Setter<V> = (styles: ChartTypeStyles, value: V) => ChartTypeStyles;

/** One value of a choice field. */
export type SymbolTabOption = { value: string; label: string };

/** The number limits of a number input. */
export type SymbolTabNumber = {
  min: number;
  max: number;
  step: number;
  /** Shown after the input ("%", "min", "ticks"). */
  unit: string | null;
};

/** One value of a choice with its own number (box size, row size, rows layout). */
export type SymbolTabSizedOption = SymbolTabOption & {
  /** The option's number input and its label; `null` when the option has none. */
  amount: (SymbolTabNumber & { label: string }) | null;
};

/** The value of a sized choice: the option and its number (`null` while none is typed). */
export type SymbolTabSizedValue = { value: string; amount: number | null };

/** A switch with a number beside it (value area %, stacked levels, initial balance). */
export type SymbolTabToggleNumber = { visible: boolean; value: number };

/** A line of a series: colour, width and line style. */
export type SymbolTabStroke = { line: ChartSeriesLine; style: ChartLineStyle };

/** The two colours of a gradient fill. */
export type SymbolTabFill = { top: ChartColor; bottom: ChartColor };

type FieldBase = {
  /** Unique within its section. */
  id: string;
  label: string;
};

/**
 * One row of the Settings → Symbol tab: what it shows and how it reads and writes the chart
 * type settings (`ChartSettings.chartStyles`).
 */
export type SymbolTabField =
  | (FieldBase & {
      kind: "toggle";
      get: (styles: ChartTypeStyles) => boolean;
      set: Setter<boolean>;
    })
  | (FieldBase & {
      kind: "color";
      get: (styles: ChartTypeStyles) => ChartColor;
      set: Setter<ChartColor>;
    })
  | (FieldBase & {
      /** A switch with the up and down colours (Body, Borders, Wick). */
      kind: "candle_part";
      get: (styles: ChartTypeStyles) => ChartCandlePart;
      set: Setter<ChartCandlePart>;
    })
  | (FieldBase & {
      /** A switch with one colour (High-low borders and labels). */
      kind: "colored_part";
      get: (styles: ChartTypeStyles) => ChartColoredPart;
      set: Setter<ChartColoredPart>;
    })
  | (FieldBase & {
      /** Colour and width. */
      kind: "line";
      get: (styles: ChartTypeStyles) => ChartSeriesLine;
      set: Setter<ChartSeriesLine>;
    })
  | (FieldBase & {
      /** Colour, width and line style. */
      kind: "stroke";
      get: (styles: ChartTypeStyles) => SymbolTabStroke;
      set: Setter<SymbolTabStroke>;
    })
  | (FieldBase & {
      kind: "fill_gradient";
      get: (styles: ChartTypeStyles) => SymbolTabFill;
      set: Setter<SymbolTabFill>;
    })
  | (FieldBase & {
      /** A value of `options`; any other value leaves the settings unchanged. */
      kind: "choice";
      options: readonly SymbolTabOption[];
      get: (styles: ChartTypeStyles) => string;
      set: Setter<string>;
    })
  | (FieldBase &
      SymbolTabNumber & {
        /** A value outside the limits is clamped; an integer field rounds. */
        kind: "number";
        get: (styles: ChartTypeStyles) => number;
        set: Setter<number>;
      })
  | (FieldBase & {
      /**
       * A choice whose option has its own number. Switching the option without a number uses
       * the option's default; an unknown option leaves the settings unchanged.
       */
      kind: "sized_choice";
      options: readonly SymbolTabSizedOption[];
      get: (styles: ChartTypeStyles) => SymbolTabSizedValue;
      set: Setter<SymbolTabSizedValue>;
    })
  | (FieldBase &
      SymbolTabNumber & {
        kind: "toggle_number";
        get: (styles: ChartTypeStyles) => SymbolTabToggleNumber;
        set: Setter<SymbolTabToggleNumber>;
      });

/** The section of a chart type: titled with the type's name, its fields in TradingView's order. */
export type SymbolTabSection = {
  chartType: ChartType;
  title: string;
  fields: readonly SymbolTabField[];
};

/** `styles` with the settings of `chartType` replaced by `patch` of them. */
function update<K extends ChartType>(
  styles: ChartTypeStyles,
  chartType: K,
  patch: (current: ChartTypeStyles[K]) => ChartTypeStyles[K]
): ChartTypeStyles {
  const next: ChartTypeStyles = { ...styles };
  next[chartType] = patch(styles[chartType]);
  return next;
}

/** `value` within the limits, rounded to a whole step when the step is whole. */
function clampNumber(value: number, limits: SymbolTabNumber): number {
  const finite = Number.isFinite(value) ? value : limits.min;
  const bounded = Math.min(limits.max, Math.max(limits.min, finite));
  return Number.isInteger(limits.step) ? Math.round(bounded) : bounded;
}

const COUNT: SymbolTabNumber = { min: 1, max: 10_000, step: 1, unit: null };
const PERCENT: SymbolTabNumber = { min: 0, max: 100, step: 1, unit: "%" };
const LEVEL_PERCENT: SymbolTabNumber = {
  min: 1,
  max: 10_000,
  step: 1,
  unit: "%",
};

function toggle(
  id: string,
  label: string,
  get: (styles: ChartTypeStyles) => boolean,
  set: Setter<boolean>
): SymbolTabField {
  return { kind: "toggle", id, label, get, set };
}

function color(
  id: string,
  label: string,
  get: (styles: ChartTypeStyles) => ChartColor,
  set: Setter<ChartColor>
): SymbolTabField {
  return { kind: "color", id, label, get, set };
}

function numberField(
  id: string,
  label: string,
  limits: SymbolTabNumber,
  get: (styles: ChartTypeStyles) => number,
  set: Setter<number>
): SymbolTabField {
  return {
    kind: "number",
    id,
    label,
    ...limits,
    get,
    set: (styles, value) => set(styles, clampNumber(value, limits)),
  };
}

function toggleNumber(
  id: string,
  label: string,
  limits: SymbolTabNumber,
  get: (styles: ChartTypeStyles) => SymbolTabToggleNumber,
  set: Setter<SymbolTabToggleNumber>
): SymbolTabField {
  return {
    kind: "toggle_number",
    id,
    label,
    ...limits,
    get,
    set: (styles, { visible, value }) =>
      set(styles, { visible, value: clampNumber(value, limits) }),
  };
}

/** A choice of `options`; a value that is none of them leaves the settings unchanged. */
function choice<V extends string>(
  id: string,
  label: string,
  options: readonly { value: V; label: string }[],
  get: (styles: ChartTypeStyles) => V,
  set: Setter<V>
): SymbolTabField {
  return {
    kind: "choice",
    id,
    label,
    options,
    get,
    set: (styles, value) => {
      const option = options.find((entry) => entry.value === value);
      return option === undefined ? styles : set(styles, option.value);
    },
  };
}

/** A sized option: its value, label, number input and the number used when none is given. */
type SizedOption<V extends string> = {
  value: V;
  label: string;
  amount: (SymbolTabNumber & { label: string; fallback: number | null }) | null;
};

function sizedChoice<V extends string>(
  id: string,
  label: string,
  options: readonly SizedOption<V>[],
  get: (styles: ChartTypeStyles) => { value: V; amount: number | null },
  set: (
    styles: ChartTypeStyles,
    value: V,
    amount: number | null
  ) => ChartTypeStyles
): SymbolTabField {
  return {
    kind: "sized_choice",
    id,
    label,
    options: options.map(({ value, label: optionLabel, amount }) => ({
      value,
      label: optionLabel,
      amount:
        amount === null
          ? null
          : {
              label: amount.label,
              min: amount.min,
              max: amount.max,
              step: amount.step,
              unit: amount.unit,
            },
    })),
    get,
    set: (styles, { value, amount }) => {
      const option = options.find((entry) => entry.value === value);
      if (option === undefined) {
        return styles;
      }
      const limits = option.amount;
      if (limits === null) {
        return set(styles, option.value, null);
      }
      const next =
        amount === null ? limits.fallback : clampNumber(amount, limits);
      return set(styles, option.value, next);
    },
  };
}

// --- Shared field groups ---------------------------------------------------------------

type CandleType =
  | "candles"
  | "hollow_candles"
  | "volume_candles"
  | "heikin_ashi";

const PREVIOUS_CLOSE_LABEL = "Color bars based on previous close";

function candlePartField(
  chartType: CandleType,
  part: "body" | "borders" | "wick",
  label: string
): SymbolTabField {
  return {
    kind: "candle_part",
    id: part,
    label,
    get: (styles) => styles[chartType][part],
    set: (styles, value) =>
      update(
        styles,
        chartType,
        (current): ChartCandleTypeStyle => ({ ...current, [part]: value })
      ),
  };
}

/** Candle fields: Color bars based on previous close (not for hollow candles), Body, Borders, Wick. */
function candleFields(
  chartType: CandleType,
  previousClose: boolean
): SymbolTabField[] {
  const parts = [
    candlePartField(chartType, "body", "Body"),
    candlePartField(chartType, "borders", "Borders"),
    candlePartField(chartType, "wick", "Wick"),
  ];
  if (!previousClose) {
    return parts;
  }
  return [
    toggle(
      "colorByPreviousClose",
      PREVIOUS_CLOSE_LABEL,
      (styles) => styles[chartType].colorByPreviousClose,
      (styles, value) =>
        update(styles, chartType, (current) => ({
          ...current,
          colorByPreviousClose: value,
        }))
    ),
    ...parts,
  ];
}

type SourceType = "line" | "line_with_markers" | "step_line" | "area" | "tpo";

function priceSourceField(
  get: (styles: ChartTypeStyles) => ChartPriceSource,
  set: Setter<ChartPriceSource>
): SymbolTabField {
  return choice("priceSource", "Price source", PRICE_SOURCE_OPTIONS, get, set);
}

/** Price source and the line (colour, width, style) of Line, Line with markers and Step line. */
function lineFields(
  chartType: "line" | "line_with_markers" | "step_line"
): SymbolTabField[] {
  return [
    sourceField(chartType),
    {
      kind: "stroke",
      id: "line",
      label: "Line",
      get: (styles) => ({
        line: styles[chartType].line,
        style: styles[chartType].lineStyle,
      }),
      set: (styles, { line, style }) =>
        update(styles, chartType, (current) => ({
          ...current,
          line,
          lineStyle: style,
        })),
    },
  ];
}

function sourceField(chartType: SourceType): SymbolTabField {
  return priceSourceField(
    (styles) => styles[chartType].priceSource,
    (styles, priceSource) =>
      update(styles, chartType, (current) => ({ ...current, priceSource }))
  );
}

function seriesLineField(
  id: string,
  label: string,
  get: (styles: ChartTypeStyles) => ChartSeriesLine,
  set: Setter<ChartSeriesLine>
): SymbolTabField {
  return { kind: "line", id, label, get, set };
}

type ProjectionType = "renko" | "line_break" | "kagi" | "point_and_figure";

/** The up and down colours of a price-based bar that is still forming. */
function projectionFields(chartType: ProjectionType): SymbolTabField[] {
  const side = (key: keyof ChartProjectionColors, label: string) =>
    color(
      `projection.${key}`,
      label,
      (styles) => styles[chartType].projection[key],
      (styles, value) =>
        update(styles, chartType, (current) => ({
          ...current,
          projection: { ...current.projection, [key]: value },
        }))
    );
  return [side("up", "Projection up"), side("down", "Projection down")];
}

type UpDownType =
  | "bars"
  | "columns"
  | "line_break"
  | "kagi"
  | "point_and_figure";

function upDownFields(
  chartType: UpDownType,
  labels: { up: string; down: string } = {
    up: "Up color",
    down: "Down color",
  }
): SymbolTabField[] {
  return [
    color(
      "up",
      labels.up,
      (styles) => styles[chartType].up,
      (styles, value) =>
        update(styles, chartType, (current) => ({ ...current, up: value }))
    ),
    color(
      "down",
      labels.down,
      (styles) => styles[chartType].down,
      (styles, value) =>
        update(styles, chartType, (current) => ({ ...current, down: value }))
    ),
  ];
}

const BOX_SIZE_OPTIONS: readonly SizedOption<ChartBoxSize["kind"]>[] = [
  {
    value: "atr",
    label: "ATR",
    amount: {
      label: "ATR length",
      min: 1,
      max: 10_000,
      step: 1,
      unit: null,
      fallback: 14,
    },
  },
  {
    value: "traditional",
    label: "Traditional",
    // No default size: the dialog prefills the current ATR size.
    amount: {
      label: "Box size",
      min: Number.MIN_VALUE,
      max: Number.MAX_VALUE,
      step: 0.00000001,
      unit: null,
      fallback: null,
    },
  },
  {
    value: "percentage",
    label: "Percentage",
    amount: {
      label: "Percentage",
      min: 0.01,
      max: 100,
      step: 0.01,
      unit: "%",
      fallback: 1,
    },
  },
];

function boxSizeValue(size: ChartBoxSize): {
  value: ChartBoxSize["kind"];
  amount: number | null;
} {
  switch (size.kind) {
    case "atr":
      return { value: "atr", amount: size.length };
    case "traditional":
      return { value: "traditional", amount: size.size };
    case "percentage":
      return { value: "percentage", amount: size.percent };
  }
}

function boxSize(
  kind: ChartBoxSize["kind"],
  amount: number | null
): ChartBoxSize {
  switch (kind) {
    case "atr":
      return { kind: "atr", length: amount ?? 14 };
    case "traditional":
      return { kind: "traditional", size: amount };
    case "percentage":
      return { kind: "percentage", percent: amount ?? 1 };
  }
}

function boxSizeField(
  id: string,
  label: string,
  get: (styles: ChartTypeStyles) => ChartBoxSize,
  set: Setter<ChartBoxSize>
): SymbolTabField {
  return sizedChoice(
    id,
    label,
    BOX_SIZE_OPTIONS,
    (styles) => boxSizeValue(get(styles)),
    (styles, kind, amount) => set(styles, boxSize(kind, amount))
  );
}

const ROW_SIZE_OPTIONS: readonly SizedOption<ChartRowSize["kind"]>[] = [
  {
    value: "auto",
    label: "Auto",
    amount: { label: "ATR length", ...COUNT, fallback: 14 },
  },
  {
    value: "ticks",
    label: "Ticks per row",
    amount: { label: "Ticks per row", ...COUNT, fallback: 100 },
  },
];

function rowSize(
  kind: ChartRowSize["kind"],
  amount: number | null
): ChartRowSize {
  switch (kind) {
    case "auto":
      return { kind: "auto", atrLength: amount ?? 14 };
    case "ticks":
      return { kind: "ticks", ticksPerRow: amount ?? 100 };
  }
}

const TPO_ROW_SIZE_OPTIONS: readonly SizedOption<
  ChartTpoTypeStyle["rowSize"]["kind"]
>[] = [
  { value: "auto", label: "Auto", amount: null },
  {
    value: "ticks",
    label: "Ticks per row",
    amount: { label: "Ticks per row", ...COUNT, fallback: 100 },
  },
];

function tpoRowSize(
  kind: ChartTpoTypeStyle["rowSize"]["kind"],
  amount: number | null
): ChartTpoTypeStyle["rowSize"] {
  switch (kind) {
    case "auto":
      return { kind: "auto" };
    case "ticks":
      return { kind: "ticks", ticksPerRow: amount ?? 100 };
  }
}

type RowsLayout = ChartSessionProfileTypeStyle["rowsLayout"];

const ROWS_LAYOUT_OPTIONS: readonly SizedOption<RowsLayout["kind"]>[] = [
  {
    value: "rows",
    label: "Number of rows",
    amount: { label: "Rows", ...COUNT, fallback: 24 },
  },
  {
    value: "ticks",
    label: "Ticks per row",
    amount: { label: "Ticks per row", ...COUNT, fallback: 100 },
  },
];

function rowsLayout(
  kind: RowsLayout["kind"],
  amount: number | null
): RowsLayout {
  switch (kind) {
    case "rows":
      return { kind: "rows", rows: amount ?? 24 };
    case "ticks":
      return { kind: "ticks", ticksPerRow: amount ?? 100 };
  }
}

function percentLevelField(
  id: string,
  label: string,
  get: (styles: ChartTypeStyles) => ChartPercentLevel,
  set: Setter<ChartPercentLevel>
): SymbolTabField {
  return toggleNumber(
    id,
    label,
    LEVEL_PERCENT,
    (styles) => {
      const level = get(styles);
      return { visible: level.visible, value: level.percent };
    },
    (styles, { visible, value }) => set(styles, { visible, percent: value })
  );
}

/** The line width closest to `width` (the widths the line-width menu offers). */
function lineWidth(width: number): ChartLineWidth {
  return CHART_LINE_WIDTHS.reduce((best, entry) =>
    Math.abs(entry - width) < Math.abs(best - width) ? entry : best
  );
}

// --- Sections -------------------------------------------------------------------------

function barsFields(): SymbolTabField[] {
  const flag = (
    id: "colorByPreviousClose" | "hlcBars" | "thinBars",
    label: string
  ) =>
    toggle(
      id,
      label,
      (styles) => styles.bars[id],
      (styles, value) =>
        update(styles, "bars", (current) => ({ ...current, [id]: value }))
    );
  return [
    flag("colorByPreviousClose", PREVIOUS_CLOSE_LABEL),
    flag("hlcBars", "HLC bars"),
    flag("thinBars", "Thin bars"),
    ...upDownFields("bars"),
  ];
}

function areaFields(): SymbolTabField[] {
  return [
    sourceField("area"),
    seriesLineField(
      "line",
      "Line",
      (styles) => styles.area.line,
      (styles, line) =>
        update(styles, "area", (current) => ({ ...current, line }))
    ),
    {
      kind: "fill_gradient",
      id: "fill",
      label: "Fill",
      get: (styles) => ({
        top: styles.area.fillTop,
        bottom: styles.area.fillBottom,
      }),
      set: (styles, { top, bottom }) =>
        update(styles, "area", (current) => ({
          ...current,
          fillTop: top,
          fillBottom: bottom,
        })),
    },
  ];
}

function hlcAreaFields(): SymbolTabField[] {
  const line = (id: "high" | "low" | "close", label: string) =>
    seriesLineField(
      id,
      label,
      (styles) => styles.hlc_area[id],
      (styles, value) =>
        update(styles, "hlc_area", (current) => ({ ...current, [id]: value }))
    );
  const fill = (id: "fillHighClose" | "fillCloseLow", label: string) =>
    color(
      id,
      label,
      (styles) => styles.hlc_area[id],
      (styles, value) =>
        update(styles, "hlc_area", (current) => ({ ...current, [id]: value }))
    );
  return [
    line("high", "High line"),
    line("low", "Low line"),
    line("close", "Close line"),
    fill("fillHighClose", "High-close fill"),
    fill("fillCloseLow", "Close-low fill"),
  ];
}

function baselineFields(): SymbolTabField[] {
  const line = (id: "topLine" | "bottomLine", label: string) =>
    seriesLineField(
      id,
      label,
      (styles) => styles.baseline[id],
      (styles, value) =>
        update(styles, "baseline", (current) => ({ ...current, [id]: value }))
    );
  const fill = (id: "topFill" | "bottomFill", label: string) =>
    color(
      id,
      label,
      (styles) => styles.baseline[id],
      (styles, value) =>
        update(styles, "baseline", (current) => ({ ...current, [id]: value }))
    );
  return [
    priceSourceField(
      (styles) => styles.baseline.priceSource,
      (styles, priceSource) =>
        update(styles, "baseline", (current) => ({ ...current, priceSource }))
    ),
    numberField(
      "baseLevelPercent",
      "Base level",
      PERCENT,
      (styles) => styles.baseline.baseLevelPercent,
      (styles, baseLevelPercent) =>
        update(styles, "baseline", (current) => ({
          ...current,
          baseLevelPercent,
        }))
    ),
    line("topLine", "Top line"),
    fill("topFill", "Top fill"),
    line("bottomLine", "Bottom line"),
    fill("bottomFill", "Bottom fill"),
  ];
}

function columnsFields(): SymbolTabField[] {
  return [
    priceSourceField(
      (styles) => styles.columns.priceSource,
      (styles, priceSource) =>
        update(styles, "columns", (current) => ({ ...current, priceSource }))
    ),
    toggle(
      "colorByPreviousClose",
      PREVIOUS_CLOSE_LABEL,
      (styles) => styles.columns.colorByPreviousClose,
      (styles, colorByPreviousClose) =>
        update(styles, "columns", (current) => ({
          ...current,
          colorByPreviousClose,
        }))
    ),
    ...upDownFields("columns"),
  ];
}

function highLowFields(): SymbolTabField[] {
  const part = (id: "borders" | "labels", label: string): SymbolTabField => ({
    kind: "colored_part",
    id,
    label,
    get: (styles) => styles.high_low[id],
    set: (styles, value) =>
      update(styles, "high_low", (current) => ({ ...current, [id]: value })),
  });
  return [
    color(
      "body",
      "Body",
      (styles) => styles.high_low.body,
      (styles, body) =>
        update(styles, "high_low", (current) => ({ ...current, body }))
    ),
    part("borders", "Borders"),
    part("labels", "Labels"),
  ];
}

function footprintFields(): SymbolTabField[] {
  type Flag =
    | "gradient"
    | "unfinishedAuction"
    | "poc"
    | "summaryInfo"
    | "ignoreZeros";
  const flag = (id: Flag, label: string) =>
    toggle(
      id,
      label,
      (styles) => styles.volume_footprint[id],
      (styles, value) =>
        update(styles, "volume_footprint", (current) => ({
          ...current,
          [id]: value,
        }))
    );
  const level = (id: "valueArea" | "imbalance", label: string) =>
    percentLevelField(
      id,
      label,
      (styles) => styles.volume_footprint[id],
      (styles, value) =>
        update(styles, "volume_footprint", (current) => ({
          ...current,
          [id]: value,
        }))
    );
  const paint = (id: "buy" | "sell" | "pocColor", label: string) =>
    color(
      id,
      label,
      (styles) => styles.volume_footprint[id],
      (styles, value) =>
        update(styles, "volume_footprint", (current) => ({
          ...current,
          [id]: value,
        }))
    );
  return [
    sizedChoice(
      "rowSize",
      "Row size",
      ROW_SIZE_OPTIONS,
      (styles) => {
        const size = styles.volume_footprint.rowSize;
        return size.kind === "auto"
          ? { value: "auto", amount: size.atrLength }
          : { value: "ticks", amount: size.ticksPerRow };
      },
      (styles, kind, amount) =>
        update(styles, "volume_footprint", (current) => ({
          ...current,
          rowSize: rowSize(kind, amount),
        }))
    ),
    choice(
      "display",
      "Display",
      [
        { value: "cluster", label: "Cluster" },
        { value: "profile", label: "Profile" },
      ],
      (styles) => styles.volume_footprint.display,
      (styles, display) =>
        update(styles, "volume_footprint", (current) => ({
          ...current,
          display,
        }))
    ),
    choice(
      "type",
      "Type",
      [
        { value: "buy_and_sell", label: "Buy and sell" },
        { value: "delta", label: "Delta" },
        { value: "total", label: "Total" },
        { value: "ladder", label: "Ladder" },
      ],
      (styles) => styles.volume_footprint.type,
      (styles, type) =>
        update(styles, "volume_footprint", (current) => ({ ...current, type }))
    ),
    flag("gradient", "Gradient"),
    flag("unfinishedAuction", "Unfinished auction"),
    level("valueArea", "Value area"),
    flag("poc", "POC"),
    flag("summaryInfo", "Summary info"),
    level("imbalance", "Imbalance"),
    toggleNumber(
      "stackedLevels",
      "Stacked levels",
      COUNT,
      (styles) => {
        const stacked = styles.volume_footprint.stackedLevels;
        return { visible: stacked.visible, value: stacked.count };
      },
      (styles, { visible, value }) =>
        update(styles, "volume_footprint", (current) => ({
          ...current,
          stackedLevels: { visible, count: value },
        }))
    ),
    numberField(
      "minimalVolume",
      "Minimal volume",
      { min: 0, max: Number.MAX_VALUE, step: 1, unit: null },
      (styles) => styles.volume_footprint.minimalVolume,
      (styles, minimalVolume) =>
        update(styles, "volume_footprint", (current) => ({
          ...current,
          minimalVolume,
        }))
    ),
    flag("ignoreZeros", "Ignore zeros"),
    choice(
      "source",
      "Source",
      [
        { value: "intrabar", label: "Intrabar" },
        { value: "ticks", label: "Ticks" },
      ],
      (styles) => styles.volume_footprint.source,
      (styles, source) =>
        update(styles, "volume_footprint", (current) => ({
          ...current,
          source,
        }))
    ),
    paint("buy", "Buy"),
    paint("sell", "Sell"),
    paint("pocColor", "POC color"),
  ];
}

/** Seconds per minute: the TPO block size is typed in minutes and stored in seconds. */
const MINUTE = 60;

function tpoFields(): SymbolTabField[] {
  type Level = keyof ChartTpoTypeStyle["levels"];
  const level = (id: Level, label: string) =>
    toggle(
      `levels.${id}`,
      label,
      (styles) => styles.tpo.levels[id],
      (styles, value) =>
        update(styles, "tpo", (current) => ({
          ...current,
          levels: { ...current.levels, [id]: value },
        }))
    );
  const flag = (id: "blocks" | "letters", label: string) =>
    toggle(
      id,
      label,
      (styles) => styles.tpo[id],
      (styles, value) =>
        update(styles, "tpo", (current) => ({ ...current, [id]: value }))
    );
  const profile = (id: "visible" | "values", label: string) =>
    toggle(
      `volumeProfile.${id}`,
      label,
      (styles) => styles.tpo.volumeProfile[id],
      (styles, value) =>
        update(styles, "tpo", (current) => ({
          ...current,
          volumeProfile: { ...current.volumeProfile, [id]: value },
        }))
    );
  const paint = (
    id: "letterColor" | "valueAreaColor" | "pocColor",
    label: string
  ) =>
    color(
      id,
      label,
      (styles) => styles.tpo[id],
      (styles, value) =>
        update(styles, "tpo", (current) => ({ ...current, [id]: value }))
    );
  return [
    // The Line settings come first (TradingView help 43000725590): price source, line colour
    // and thickness.
    sourceField("tpo"),
    seriesLineField(
      "line",
      "Line",
      (styles) => styles.tpo.line,
      (styles, line) =>
        update(styles, "tpo", (current) => ({ ...current, line }))
    ),
    numberField(
      "blockSize",
      "Block size",
      { min: 1, max: 44_640, step: 1, unit: "min" },
      (styles) => styles.tpo.blockSize / MINUTE,
      (styles, minutes) =>
        update(styles, "tpo", (current) => ({
          ...current,
          blockSize: minutes * MINUTE,
        }))
    ),
    choice(
      "period",
      "Period",
      [
        { value: "day", label: "Day" },
        { value: "week", label: "Week" },
        { value: "month", label: "Month" },
      ],
      (styles) => styles.tpo.period,
      (styles, period) =>
        update(styles, "tpo", (current) => ({ ...current, period }))
    ),
    numberField(
      "periods",
      "Periods",
      COUNT,
      (styles) => styles.tpo.periods,
      (styles, periods) =>
        update(styles, "tpo", (current) => ({ ...current, periods }))
    ),
    sizedChoice(
      "rowSize",
      "Row size",
      TPO_ROW_SIZE_OPTIONS,
      (styles) => {
        const size = styles.tpo.rowSize;
        return size.kind === "auto"
          ? { value: "auto", amount: null }
          : { value: "ticks", amount: size.ticksPerRow };
      },
      (styles, kind, amount) =>
        update(styles, "tpo", (current) => ({
          ...current,
          rowSize: tpoRowSize(kind, amount),
        }))
    ),
    numberField(
      "valueAreaPercent",
      "Value area",
      PERCENT,
      (styles) => styles.tpo.valueAreaPercent,
      (styles, valueAreaPercent) =>
        update(styles, "tpo", (current) => ({ ...current, valueAreaPercent }))
    ),
    toggleNumber(
      "initialBalance",
      "Initial balance range",
      { ...COUNT, unit: "blocks" },
      (styles) => ({
        visible: styles.tpo.initialBalance.visible,
        value: styles.tpo.initialBalance.blocks,
      }),
      (styles, { visible, value }) =>
        update(styles, "tpo", (current) => ({
          ...current,
          initialBalance: { visible, blocks: value },
        }))
    ),
    level("poc", "POC"),
    level("vah", "VAH"),
    level("val", "VAL"),
    level("poorHighLow", "Poor high/low"),
    level("singlePrints", "Single prints"),
    level("open", "Open"),
    level("close", "Close"),
    level("midpoint", "Midpoint"),
    flag("blocks", "Blocks"),
    flag("letters", "Letters"),
    numberField(
      "nonValueAreaOpacity",
      "Non-value-area opacity",
      PERCENT,
      (styles) => styles.tpo.nonValueAreaOpacity,
      (styles, nonValueAreaOpacity) =>
        update(styles, "tpo", (current) => ({
          ...current,
          nonValueAreaOpacity,
        }))
    ),
    profile("visible", "Volume profile"),
    profile("values", "Volume profile values"),
    paint("letterColor", "Letters color"),
    paint("valueAreaColor", "Value area color"),
    paint("pocColor", "POC color"),
  ];
}

function sessionProfileFields(): SymbolTabField[] {
  type Flag =
    | "extendPocVaRight"
    | "vahVal"
    | "developingPoc"
    | "developingVa"
    | "values";
  const flag = (id: Flag, label: string) =>
    toggle(
      id,
      label,
      (styles) => styles.session_volume_profile[id],
      (styles, value) =>
        update(styles, "session_volume_profile", (current) => ({
          ...current,
          [id]: value,
        }))
    );
  const paint = (
    id: "up" | "down" | "valueAreaUp" | "valueAreaDown" | "pocColor",
    label: string
  ) =>
    color(
      id,
      label,
      (styles) => styles.session_volume_profile[id],
      (styles, value) =>
        update(styles, "session_volume_profile", (current) => ({
          ...current,
          [id]: value,
        }))
    );
  return [
    sizedChoice(
      "rowsLayout",
      "Rows layout",
      ROWS_LAYOUT_OPTIONS,
      (styles) => {
        const layout = styles.session_volume_profile.rowsLayout;
        return layout.kind === "rows"
          ? { value: "rows", amount: layout.rows }
          : { value: "ticks", amount: layout.ticksPerRow };
      },
      (styles, kind, amount) =>
        update(styles, "session_volume_profile", (current) => ({
          ...current,
          rowsLayout: rowsLayout(kind, amount),
        }))
    ),
    choice(
      "volume",
      "Volume",
      [
        { value: "up_down", label: "Up/Down" },
        { value: "total", label: "Total" },
        { value: "delta", label: "Delta" },
      ],
      (styles) => styles.session_volume_profile.volume,
      (styles, volume) =>
        update(styles, "session_volume_profile", (current) => ({
          ...current,
          volume,
        }))
    ),
    numberField(
      "valueAreaPercent",
      "Value area",
      PERCENT,
      (styles) => styles.session_volume_profile.valueAreaPercent,
      (styles, valueAreaPercent) =>
        update(styles, "session_volume_profile", (current) => ({
          ...current,
          valueAreaPercent,
        }))
    ),
    flag("extendPocVaRight", "Extend POC and VA right"),
    toggleNumber(
      "poc",
      "POC",
      { min: 1, max: 4, step: 1, unit: "px" },
      (styles) => ({
        visible: styles.session_volume_profile.poc.visible,
        value: styles.session_volume_profile.poc.width,
      }),
      (styles, { visible, value }) =>
        update(styles, "session_volume_profile", (current) => ({
          ...current,
          poc: { visible, width: lineWidth(value) },
        }))
    ),
    flag("vahVal", "VAH and VAL"),
    flag("developingPoc", "Developing POC"),
    flag("developingVa", "Developing VA"),
    numberField(
      "widthPercent",
      "Width",
      { min: 1, max: 100, step: 1, unit: "%" },
      (styles) => styles.session_volume_profile.widthPercent,
      (styles, widthPercent) =>
        update(styles, "session_volume_profile", (current) => ({
          ...current,
          widthPercent,
        }))
    ),
    choice(
      "placement",
      "Placement",
      [
        { value: "left", label: "Left" },
        { value: "right", label: "Right" },
      ],
      (styles) => styles.session_volume_profile.placement,
      (styles, placement) =>
        update(styles, "session_volume_profile", (current) => ({
          ...current,
          placement,
        }))
    ),
    flag("values", "Values"),
    paint("up", "Up volume"),
    paint("down", "Down volume"),
    paint("valueAreaUp", "Value area up"),
    paint("valueAreaDown", "Value area down"),
    paint("pocColor", "POC color"),
    // The profile sits on candles drawn with the Candles settings.
    ...candleFields("candles", true).map(
      (field): SymbolTabField => ({ ...field, id: `candles.${field.id}` })
    ),
  ];
}

function renkoFields(): SymbolTabField[] {
  type Paint =
    | "up"
    | "down"
    | "borderUp"
    | "borderDown"
    | "wickUp"
    | "wickDown";
  const paint = (id: Paint, label: string) =>
    color(
      id,
      label,
      (styles) => styles.renko[id],
      (styles, value) =>
        update(styles, "renko", (current) => ({ ...current, [id]: value }))
    );
  return [
    choice(
      "source",
      "Source",
      [
        { value: "close", label: "Close" },
        { value: "ohlc", label: "OHLC" },
      ],
      (styles) => styles.renko.source,
      (styles, source) =>
        update(styles, "renko", (current) => ({ ...current, source }))
    ),
    boxSizeField(
      "boxSize",
      "Box size assignment method",
      (styles) => styles.renko.boxSize,
      (styles, size) =>
        update(styles, "renko", (current) => ({ ...current, boxSize: size }))
    ),
    toggle(
      "wicks",
      "Wicks",
      (styles) => styles.renko.wicks,
      (styles, wicks) =>
        update(styles, "renko", (current) => ({ ...current, wicks }))
    ),
    paint("up", "Up color"),
    paint("down", "Down color"),
    paint("borderUp", "Border up color"),
    paint("borderDown", "Border down color"),
    paint("wickUp", "Wick up color"),
    paint("wickDown", "Wick down color"),
    ...projectionFields("renko"),
  ];
}

function lineBreakFields(): SymbolTabField[] {
  return [
    numberField(
      "lines",
      "Number of lines",
      { min: 1, max: 100, step: 1, unit: null },
      (styles) => styles.line_break.lines,
      (styles, lines) =>
        update(styles, "line_break", (current) => ({ ...current, lines }))
    ),
    ...upDownFields("line_break"),
    ...projectionFields("line_break"),
  ];
}

function kagiFields(): SymbolTabField[] {
  return [
    boxSizeField(
      "reversal",
      "Reversal assignment method",
      (styles) => styles.kagi.reversal,
      (styles, reversal) =>
        update(styles, "kagi", (current) => ({ ...current, reversal }))
    ),
    ...upDownFields("kagi", { up: "Yang color", down: "Yin color" }),
    ...projectionFields("kagi"),
  ];
}

function pointAndFigureFields(): SymbolTabField[] {
  return [
    choice(
      "source",
      "Source",
      [
        { value: "high_low", label: "High/Low" },
        { value: "close", label: "Close" },
      ],
      (styles) => styles.point_and_figure.source,
      (styles, source) =>
        update(styles, "point_and_figure", (current) => ({
          ...current,
          source,
        }))
    ),
    boxSizeField(
      "boxSize",
      "Box size assignment method",
      (styles) => styles.point_and_figure.boxSize,
      (styles, size) =>
        update(styles, "point_and_figure", (current) => ({
          ...current,
          boxSize: size,
        }))
    ),
    numberField(
      "reversal",
      "Reversal amount",
      { min: 1, max: 100, step: 1, unit: "boxes" },
      (styles) => styles.point_and_figure.reversal,
      (styles, reversal) =>
        update(styles, "point_and_figure", (current) => ({
          ...current,
          reversal,
        }))
    ),
    toggle(
      "oneStepBack",
      "One step back building",
      (styles) => styles.point_and_figure.oneStepBack,
      (styles, oneStepBack) =>
        update(styles, "point_and_figure", (current) => ({
          ...current,
          oneStepBack,
        }))
    ),
    ...upDownFields("point_and_figure"),
    ...projectionFields("point_and_figure"),
  ];
}

/** The fields of a chart type's section, in TradingView's documented order. */
function sectionFields(chartType: ChartType): SymbolTabField[] {
  switch (chartType) {
    case "bars":
      return barsFields();
    case "candles":
      return candleFields("candles", true);
    case "hollow_candles":
      // The hollow rule always colours by the previous close: no toggle (TradingView docs).
      return candleFields("hollow_candles", false);
    case "volume_candles":
      return candleFields("volume_candles", true);
    case "heikin_ashi":
      return candleFields("heikin_ashi", true);
    case "line":
    case "line_with_markers":
    case "step_line":
      return lineFields(chartType);
    case "area":
      return areaFields();
    case "hlc_area":
      return hlcAreaFields();
    case "baseline":
      return baselineFields();
    case "columns":
      return columnsFields();
    case "high_low":
      return highLowFields();
    case "volume_footprint":
      return footprintFields();
    case "tpo":
      return tpoFields();
    case "session_volume_profile":
      return sessionProfileFields();
    case "renko":
      return renkoFields();
    case "line_break":
      return lineBreakFields();
    case "kagi":
      return kagiFields();
    case "point_and_figure":
      return pointAndFigureFields();
  }
}

/** The Settings → Symbol section of `chartType`: titled with its name, with its fields. */
export function symbolTabSection(chartType: ChartType): SymbolTabSection {
  return {
    chartType,
    title: CHART_TYPE_LABELS[chartType],
    fields: sectionFields(chartType),
  };
}
