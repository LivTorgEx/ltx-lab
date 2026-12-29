import {
  BollingerBands,
  ChandelierExit,
  CommodityChannelIndex,
  EmaCross,
  ExponentialMovingAverage,
  MEAN_REVERSION_CHANNEL_BANDS,
  MeanReversionChannel,
  MoneyFlowIndex,
  NormalizedAverageTrueRange,
  ParabolicStopAndReverse,
  RelativeStrengthIndex,
  SimpleMovingAverage,
  Stochastic,
} from "@ltx-lab/ta";
import type { Candle } from "@ltx-lab/ta";

/** QuantFlow `ta.*` indicator names (normalized: lowercase letters and digits). */
export type IndicatorName =
  | "ema"
  | "rsi"
  | "natr"
  | "bollingerbands"
  | "mfi"
  | "cci"
  | "stoch"
  | "emacross"
  | "mrc"
  | "volume"
  | "sar"
  | "chandelierexit"
  | "candle";

export type IndicatorParameterKind = "integer" | "number";

export type IndicatorParameter = {
  readonly name: string;
  /** `integer` parameters must be whole numbers ≤ `MAX_INTEGER_PARAMETER`. */
  readonly kind: IndicatorParameterKind;
  /** Value used when this optional trailing parameter is omitted. */
  readonly defaultValue?: number;
};

export type IndicatorOutputKind = "number" | "boolean" | "string";

export type IndicatorOutput = {
  /** Normalized output name (lowercase letters and digits). */
  readonly name: string;
  readonly kind: IndicatorOutputKind;
  /**
   * `true` when the output is null by design on some bars (the inactive SAR
   * side). Independently of this flag, a `number` output is null on any bar
   * where its value is not finite (for example RSI without any movement).
   */
  readonly nullable: boolean;
};

/** Where the chart draws the indicator: on the price pane or below it. */
export type IndicatorPane = "main" | "sub";

/** One output value of one bar. */
export type IndicatorValue = number | boolean | string | null;

/** All outputs of one bar, keyed by normalized output name. */
export type IndicatorRow = { readonly [output: string]: IndicatorValue };

/** Stateful calculator: feed closed bars in time order. */
export type IndicatorCalculator = {
  next(candle: Candle): IndicatorRow;
};

export type IndicatorDefinition = {
  readonly name: IndicatorName;
  /** Short display title for the chart legend. */
  readonly title: string;
  /** Parameter positions in call order. */
  readonly parameters: readonly IndicatorParameter[];
  /** Accepted argument counts (exact, not minimums). */
  readonly parameterCounts: readonly number[];
  /** Every declared output is present in every non-warm-up row. */
  readonly outputs: readonly IndicatorOutput[];
  readonly pane: IndicatorPane;
  /** Builds a calculator from parameters validated by `createIndicatorConfig`. */
  readonly create: (parameters: readonly number[]) => IndicatorCalculator;
};

/** A validated indicator call: the name and the parameters as written. */
export type IndicatorConfig = {
  readonly name: IndicatorName;
  readonly parameters: readonly number[];
};

export type IndicatorConfigResult =
  | {
      readonly ok: true;
      readonly config: IndicatorConfig;
      readonly definition: IndicatorDefinition;
    }
  | { readonly ok: false; readonly error: string };

export type IndicatorOutputResult =
  | { readonly ok: true; readonly output: IndicatorOutput }
  | { readonly ok: false; readonly error: string };

/** Largest accepted value of an `integer` parameter (period, smoothing). */
export const MAX_INTEGER_PARAMETER = 2000;

/** Bollinger band width in standard deviations. */
const BOLLINGER_MULTIPLIER = 2;

/**
 * Normalizes an indicator or output name the way QuantFlow does: keeps ASCII
 * letters and digits and lowercases them, so `Bollinger_Bands`, `next_sar`
 * and `nextSar` become `bollingerbands`, `nextsar` and `nextsar`.
 */
export function normalizeIndicatorName(name: string): string {
  return name.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
}

/** A non-finite number (NaN, ±Infinity) becomes null. */
function finite(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

/** Parameter at `index`, or `fallback` when an optional one is omitted. */
function parameterAt(
  parameters: readonly number[],
  index: number,
  fallback: number
): number {
  return parameters[index] ?? fallback;
}

type OutputSpec<N extends string> = {
  readonly name: N;
  readonly kind: IndicatorOutputKind;
  readonly nullable?: boolean;
};

type DefinitionSpec<N extends string> = {
  readonly name: IndicatorName;
  readonly title: string;
  readonly parameters: readonly IndicatorParameter[];
  readonly parameterCounts: readonly number[];
  readonly outputs: readonly OutputSpec<N>[];
  readonly pane: IndicatorPane;
  /** Extra cross-parameter rule; returns an error message when violated. */
  readonly check?: (parameters: readonly number[]) => string | undefined;
  /**
   * The row type is derived from the declared output names, so the compiler
   * rejects a calculator that misses a declared output. (Extra keys are not
   * a compile error; the catalog test checks that rows hold exactly the
   * declared outputs.)
   */
  readonly create: (parameters: readonly number[]) => {
    next(candle: Candle): { readonly [K in NoInfer<N>]: IndicatorValue };
  };
};

type CheckedDefinition = IndicatorDefinition & {
  readonly check: (parameters: readonly number[]) => string | undefined;
};

function noCheck(): undefined {
  return undefined;
}

function defineIndicator<N extends string>(
  spec: DefinitionSpec<N>
): CheckedDefinition {
  return {
    name: spec.name,
    title: spec.title,
    parameters: spec.parameters,
    parameterCounts: spec.parameterCounts,
    outputs: spec.outputs.map(
      (output): IndicatorOutput => ({
        name: output.name,
        kind: output.kind,
        nullable: output.nullable ?? false,
      })
    ),
    pane: spec.pane,
    check: spec.check ?? noCheck,
    create: spec.create,
  };
}

const PERIOD: IndicatorParameter = { name: "period", kind: "integer" };

const EMA = defineIndicator({
  name: "ema",
  title: "EMA",
  parameters: [PERIOD],
  parameterCounts: [1],
  outputs: [{ name: "value", kind: "number" }],
  pane: "main",
  create: (parameters) => {
    const ema = new ExponentialMovingAverage(parameterAt(parameters, 0, 1));
    return {
      next: (candle) => ({ value: finite(ema.next(candle.close)) }),
    };
  },
});

const RSI = defineIndicator({
  name: "rsi",
  title: "RSI",
  parameters: [PERIOD],
  parameterCounts: [1],
  outputs: [{ name: "value", kind: "number" }],
  pane: "sub",
  create: (parameters) => {
    const rsi = new RelativeStrengthIndex(parameterAt(parameters, 0, 1));
    return {
      next: (candle) => ({ value: finite(rsi.next(candle)) }),
    };
  },
});

const NATR = defineIndicator({
  name: "natr",
  title: "NATR",
  parameters: [PERIOD],
  parameterCounts: [1],
  outputs: [
    { name: "value", kind: "number" },
    { name: "atr", kind: "number" },
  ],
  pane: "sub",
  create: (parameters) => {
    const natr = new NormalizedAverageTrueRange(parameterAt(parameters, 0, 1));
    return {
      next: (candle) => {
        const output = natr.next(candle);
        return { value: finite(output.natr), atr: finite(output.atr) };
      },
    };
  },
});

const BOLLINGER_BANDS = defineIndicator({
  name: "bollingerbands",
  title: "BB",
  parameters: [PERIOD],
  parameterCounts: [1],
  outputs: [
    { name: "value", kind: "number" },
    { name: "average", kind: "number" },
    { name: "upper", kind: "number" },
    { name: "lower", kind: "number" },
  ],
  pane: "main",
  create: (parameters) => {
    const bands = new BollingerBands(
      parameterAt(parameters, 0, 1),
      BOLLINGER_MULTIPLIER
    );
    return {
      next: (candle) => {
        const output = bands.next(candle.close);
        const average = finite(output.average);
        return {
          value: average,
          average,
          upper: finite(output.upper),
          lower: finite(output.lower),
        };
      },
    };
  },
});

const MFI = defineIndicator({
  name: "mfi",
  title: "MFI",
  parameters: [PERIOD],
  parameterCounts: [1],
  outputs: [{ name: "value", kind: "number" }],
  pane: "sub",
  create: (parameters) => {
    const mfi = new MoneyFlowIndex(parameterAt(parameters, 0, 1));
    return {
      next: (candle) => ({ value: finite(mfi.next(candle)) }),
    };
  },
});

const CCI = defineIndicator({
  name: "cci",
  title: "CCI",
  parameters: [PERIOD],
  parameterCounts: [1],
  outputs: [{ name: "value", kind: "number" }],
  pane: "sub",
  create: (parameters) => {
    const cci = new CommodityChannelIndex(parameterAt(parameters, 0, 1));
    return {
      next: (candle) => ({ value: finite(cci.next(candle)) }),
    };
  },
});

const STOCH = defineIndicator({
  name: "stoch",
  title: "Stoch",
  parameters: [
    PERIOD,
    { name: "smooth_k", kind: "integer" },
    { name: "smooth_d", kind: "integer" },
  ],
  parameterCounts: [3],
  outputs: [
    { name: "value", kind: "number" },
    { name: "k", kind: "number" },
    { name: "d", kind: "number" },
  ],
  pane: "sub",
  create: (parameters) => {
    const stoch = new Stochastic(
      parameterAt(parameters, 0, 1),
      parameterAt(parameters, 1, 1),
      parameterAt(parameters, 2, 1)
    );
    return {
      next: (candle) => {
        const output = stoch.next(candle);
        const d = finite(output.d);
        return { value: d, k: finite(output.k), d };
      },
    };
  },
});

const EMA_CROSS = defineIndicator({
  name: "emacross",
  title: "EMA Cross",
  parameters: [
    { name: "fast", kind: "integer" },
    { name: "slow", kind: "integer" },
  ],
  parameterCounts: [2],
  outputs: [
    { name: "value", kind: "number" },
    { name: "fast", kind: "number" },
    { name: "slow", kind: "number" },
  ],
  pane: "sub",
  create: (parameters) => {
    const cross = new EmaCross(
      parameterAt(parameters, 0, 1),
      parameterAt(parameters, 1, 1)
    );
    return {
      next: (candle) => {
        const output = cross.next(candle);
        return {
          value: finite(output.emaFast - output.emaSlow),
          fast: finite(output.emaFast),
          slow: finite(output.emaSlow),
        };
      },
    };
  },
});

const MRC = defineIndicator({
  name: "mrc",
  title: "MRC",
  parameters: [PERIOD],
  parameterCounts: [1],
  outputs: [
    { name: "value", kind: "number" },
    { name: "middle", kind: "number" },
    { name: "meanline", kind: "number" },
    { name: "upinner", kind: "number" },
    { name: "downinner", kind: "number" },
    { name: "upsmall", kind: "number" },
    { name: "downsmall", kind: "number" },
    { name: "upouter", kind: "number" },
    { name: "downouter", kind: "number" },
    { name: "upbig", kind: "number" },
    { name: "downbig", kind: "number" },
  ],
  pane: "main",
  create: (parameters) => {
    const mrc = new MeanReversionChannel(
      parameterAt(parameters, 0, 1),
      MEAN_REVERSION_CHANNEL_BANDS.inner,
      MEAN_REVERSION_CHANNEL_BANDS.small,
      MEAN_REVERSION_CHANNEL_BANDS.outer,
      MEAN_REVERSION_CHANNEL_BANDS.big
    );
    return {
      next: (candle) => {
        const output = mrc.next(candle);
        const middle = finite(output.meanLine);
        return {
          value: middle,
          middle,
          meanline: middle,
          upinner: finite(output.upInner),
          downinner: finite(output.downInner),
          upsmall: finite(output.upSmall),
          downsmall: finite(output.downSmall),
          upouter: finite(output.upOuter),
          downouter: finite(output.downOuter),
          upbig: finite(output.upBig),
          downbig: finite(output.downBig),
        };
      },
    };
  },
});

const VOLUME = defineIndicator({
  name: "volume",
  title: "Volume",
  parameters: [PERIOD],
  parameterCounts: [1],
  outputs: [
    { name: "value", kind: "number" },
    { name: "average", kind: "number" },
  ],
  pane: "sub",
  create: (parameters) => {
    const sma = new SimpleMovingAverage(parameterAt(parameters, 0, 1));
    return {
      next: (candle) => ({
        value: finite(candle.volume),
        average: finite(sma.next(candle.volume)),
      }),
    };
  },
});

const SAR_STEP: IndicatorParameter = {
  name: "step",
  kind: "number",
  defaultValue: 0.02,
};
const SAR_MAX: IndicatorParameter = {
  name: "max",
  kind: "number",
  defaultValue: 0.2,
};

const SAR = defineIndicator({
  name: "sar",
  title: "SAR",
  parameters: [PERIOD, SAR_STEP, SAR_MAX],
  parameterCounts: [1, 3],
  outputs: [
    { name: "value", kind: "number" },
    { name: "long", kind: "number", nullable: true },
    { name: "short", kind: "number", nullable: true },
    { name: "uptrend", kind: "boolean" },
    { name: "direction", kind: "string" },
    { name: "nextsar", kind: "number" },
    { name: "extremeprice", kind: "number" },
  ],
  pane: "main",
  check: (parameters) => {
    const step = parameterAt(parameters, 1, SAR_STEP.defaultValue ?? 0);
    const max = parameterAt(parameters, 2, SAR_MAX.defaultValue ?? 0);
    return max < step
      ? "indicator sar requires a maximum acceleration not below its step"
      : undefined;
  },
  create: (parameters) => {
    // The period only sets the warm-up length.
    const step = parameterAt(parameters, 1, SAR_STEP.defaultValue ?? 0);
    const max = parameterAt(parameters, 2, SAR_MAX.defaultValue ?? 0);
    const sar = new ParabolicStopAndReverse(step, step, max);
    let initialized = false;
    return {
      next: (candle) => {
        let value: number;
        if (initialized) {
          value = sar.next(candle);
        } else {
          initialized = true;
          value = sar.initializeWithCandle(candle);
        }
        const uptrend = sar.uptrend;
        return {
          value: finite(value),
          long: uptrend ? finite(value) : null,
          short: uptrend ? null : finite(value),
          uptrend,
          direction: uptrend ? "long" : "short",
          nextsar: finite(sar.nextSar),
          extremeprice: finite(sar.extremePrice),
        };
      },
    };
  },
});

const CHANDELIER_MULTIPLIER: IndicatorParameter = {
  name: "multiplier",
  kind: "number",
  defaultValue: 3,
};

const CHANDELIER_EXIT = defineIndicator({
  name: "chandelierexit",
  title: "CE",
  parameters: [PERIOD, CHANDELIER_MULTIPLIER],
  parameterCounts: [1, 2],
  outputs: [
    { name: "value", kind: "number" },
    { name: "long", kind: "number" },
    { name: "short", kind: "number" },
  ],
  pane: "main",
  create: (parameters) => {
    const exit = new ChandelierExit(
      parameterAt(parameters, 0, 1),
      parameterAt(parameters, 1, CHANDELIER_MULTIPLIER.defaultValue ?? 0)
    );
    return {
      next: (candle) => {
        const output = exit.next(candle);
        const long = finite(output.long);
        return { value: long, long, short: finite(output.short) };
      },
    };
  },
});

const CANDLE = defineIndicator({
  name: "candle",
  title: "Candle",
  parameters: [],
  parameterCounts: [0],
  outputs: [
    { name: "value", kind: "number" },
    { name: "open", kind: "number" },
    { name: "high", kind: "number" },
    { name: "low", kind: "number" },
    { name: "close", kind: "number" },
    { name: "volume", kind: "number" },
    { name: "qtybuy", kind: "number" },
    { name: "qtysell", kind: "number" },
    { name: "time", kind: "number" },
  ],
  pane: "main",
  create: () => ({
    next: (candle) => ({
      value: finite(candle.close),
      open: finite(candle.open),
      high: finite(candle.high),
      low: finite(candle.low),
      close: finite(candle.close),
      volume: finite(candle.volume),
      qtybuy: candle.qty_buy === undefined ? null : finite(candle.qty_buy),
      qtysell: candle.qty_sell === undefined ? null : finite(candle.qty_sell),
      time: finite(candle.timestamp),
    }),
  }),
});

const DEFINITIONS: { readonly [N in IndicatorName]: CheckedDefinition } = {
  ema: EMA,
  rsi: RSI,
  natr: NATR,
  bollingerbands: BOLLINGER_BANDS,
  mfi: MFI,
  cci: CCI,
  stoch: STOCH,
  emacross: EMA_CROSS,
  mrc: MRC,
  volume: VOLUME,
  sar: SAR,
  chandelierexit: CHANDELIER_EXIT,
  candle: CANDLE,
};

/** Every `ta.*` indicator the engine computes, in documentation order. */
export const INDICATOR_CATALOG: readonly IndicatorDefinition[] = [
  DEFINITIONS.ema,
  DEFINITIONS.rsi,
  DEFINITIONS.natr,
  DEFINITIONS.bollingerbands,
  DEFINITIONS.mfi,
  DEFINITIONS.cci,
  DEFINITIONS.stoch,
  DEFINITIONS.emacross,
  DEFINITIONS.mrc,
  DEFINITIONS.volume,
  DEFINITIONS.sar,
  DEFINITIONS.chandelierexit,
  DEFINITIONS.candle,
];

/** The definition of a known indicator. */
export function getIndicatorDefinition(
  name: IndicatorName
): IndicatorDefinition {
  return DEFINITIONS[name];
}

/** Looks an indicator up by any spelling (`Bollinger_Bands`, `EMA`, …). */
export function findIndicator(name: string): IndicatorDefinition | undefined {
  const normalized = normalizeIndicatorName(name);
  return INDICATOR_CATALOG.find((definition) => definition.name === normalized);
}

function invalid(error: string): IndicatorConfigResult {
  return { ok: false, error };
}

/**
 * Validates an indicator call and returns its configuration. The checks and
 * messages follow the live bot: positive finite parameters, a known name, an
 * accepted parameter count, whole-number `integer` parameters up to
 * `MAX_INTEGER_PARAMETER`, then the indicator's own rule.
 */
export function createIndicatorConfig(
  name: string,
  parameters: readonly number[]
): IndicatorConfigResult {
  if (parameters.some((value) => !Number.isFinite(value) || value <= 0)) {
    return invalid("indicator parameters must be positive finite numbers");
  }
  const normalized = normalizeIndicatorName(name);
  const definition = findIndicator(normalized);
  if (definition === undefined) {
    return invalid(`unsupported indicator ${normalized}`);
  }
  if (!definition.parameterCounts.includes(parameters.length)) {
    return invalid(
      `unsupported indicator configuration: ${normalized}(${parameters.join(", ")})`
    );
  }
  for (let index = 0; index < parameters.length; index++) {
    const value = parameters[index] ?? 0;
    const parameter = definition.parameters[index];
    if (parameter?.kind !== "integer") {
      continue;
    }
    if (!Number.isInteger(value)) {
      return invalid(
        `indicator ${normalized} requires an integer parameter at position ${index + 1}`
      );
    }
    if (value > MAX_INTEGER_PARAMETER) {
      return invalid(
        `indicator parameter exceeds the supported maximum of ${MAX_INTEGER_PARAMETER}`
      );
    }
  }
  const ruleError = DEFINITIONS[definition.name].check(parameters);
  if (ruleError !== undefined) {
    return invalid(ruleError);
  }
  return {
    ok: true,
    config: { name: definition.name, parameters: [...parameters] },
    definition,
  };
}

/** Validates an output selection such as `.next_sar` for an indicator. */
export function validateIndicatorOutput(
  name: IndicatorName,
  output: string
): IndicatorOutputResult {
  const normalized = normalizeIndicatorName(output);
  const match = DEFINITIONS[name].outputs.find(
    (candidate) => candidate.name === normalized
  );
  if (match === undefined) {
    return {
      ok: false,
      error: `unsupported output ${normalized} for indicator ${name}`,
    };
  }
  return { ok: true, output: match };
}

/** Stable cache key of a configuration, e.g. `sar(14,0.02,0.2)`. */
export function indicatorConfigKey(config: IndicatorConfig): string {
  return `${config.name}(${config.parameters.join(",")})`;
}
