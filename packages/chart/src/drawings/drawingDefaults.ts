import { paletteColor, themeColor } from "../display/chartColor";
import type { ChartColor } from "../types/client/color";
import type {
  AnchoredVwapProperties,
  ArrowMarkProperties,
  ArrowMarkTool,
  BarsPatternProperties,
  BrushProperties,
  BrushTool,
  ChannelProperties,
  ChannelTool,
  CycleProperties,
  CycleTool,
  DrawingFill,
  DrawingHorzAlign,
  DrawingLevel,
  DrawingLineStyle,
  DrawingRatioLevel,
  DrawingStroke,
  DrawingText,
  DrawingTextStyle,
  DrawingVertAlign,
  ElliottProperties,
  ElliottTool,
  FibProperties,
  FibTool,
  GannProperties,
  GannTool,
  GhostFeedProperties,
  GlyphProperties,
  GlyphTool,
  ImageProperties,
  LevelLineProperties,
  LevelLineTool,
  ParallelChannelProperties,
  PathProperties,
  PathTool,
  PatternProperties,
  PatternTool,
  PitchforkProperties,
  PitchforkTool,
  PositionForecastProperties,
  PositionTool,
  RangeProperties,
  RangeTool,
  RegressionTrendProperties,
  RiskRewardProperties,
  SectorProperties,
  SegmentProperties,
  SegmentTool,
  ShapeProperties,
  ShapeTool,
  TableProperties,
  TextBlockProperties,
  TextBlockTool,
  VolumeProfileProperties,
  VolumeProfileTool,
} from "./types";

/**
 * Default properties of the saved drawing tools: TradingView's defaults (its documentation;
 * unverified where it is gated), with theme colours: `primary` for lines and
 * fills, `long` / `short` for profit and stop, `foreground` for text. Level tools keep
 * TradingView's per-level hues, mapped to the kit palette's 500 shade. Every value sits in this
 * file, so a later change edits one place.
 *
 * The `legacy*` builders give the properties that keep the look of drawings saved before
 * (stored document version 1).
 */

/** Properties of every family, built for a tool of the family. */
export type DrawingPropertySource = {
  segment(tool: SegmentTool): SegmentProperties;
  levelLine(tool: LevelLineTool): LevelLineProperties;
  parallelChannel(): ParallelChannelProperties;
  regressionTrend(): RegressionTrendProperties;
  channel(tool: ChannelTool): ChannelProperties;
  pitchfork(tool: PitchforkTool): PitchforkProperties;
  fib(tool: FibTool): FibProperties;
  gann(tool: GannTool): GannProperties;
  pattern(tool: PatternTool): PatternProperties;
  elliott(tool: ElliottTool): ElliottProperties;
  cycle(tool: CycleTool): CycleProperties;
  riskReward(tool: PositionTool): RiskRewardProperties;
  positionForecast(): PositionForecastProperties;
  barsPattern(): BarsPatternProperties;
  ghostFeed(): GhostFeedProperties;
  sector(): SectorProperties;
  anchoredVwap(): AnchoredVwapProperties;
  volumeProfile(tool: VolumeProfileTool): VolumeProfileProperties;
  range(tool: RangeTool): RangeProperties;
  brush(tool: BrushTool): BrushProperties;
  arrowMark(tool: ArrowMarkTool): ArrowMarkProperties;
  shape(tool: ShapeTool): ShapeProperties;
  path(tool: PathTool): PathProperties;
  textBlock(tool: TextBlockTool): TextBlockProperties;
  table(): TableProperties;
  image(): ImageProperties;
  glyph(tool: GlyphTool): GlyphProperties;
};

/** TradingView's level hues at the kit palette's 500 shade (the `ColorPicker` palette). */
const HUE = {
  gray: "#6b7280",
  red: "#ef4444",
  orange: "#f97316",
  green: "#22c55e",
  teal: "#14b8a6",
  cyan: "#06b6d4",
  blue: "#3b82f6",
  purple: "#a855f7",
  pink: "#ec4899",
} as const;

type Hue = keyof typeof HUE;

const primary = (opacity = 1): ChartColor => themeColor("primary", opacity);
const foreground = (): ChartColor => themeColor("foreground");

function stroke(
  width: number,
  style: DrawingLineStyle = "solid",
  color: ChartColor = primary()
): DrawingStroke {
  return { color, width, style };
}

function fill(visible: boolean, color: ChartColor): DrawingFill {
  return { visible, color };
}

function textStyle(
  size: number,
  color: ChartColor = foreground()
): DrawingTextStyle {
  return { color, size, bold: false, italic: false };
}

function text(
  size: number,
  horzAlign: DrawingHorzAlign,
  vertAlign: DrawingVertAlign
): DrawingText {
  return { content: "", style: textStyle(size), horzAlign, vertAlign };
}

function level(coeff: number, hue: Hue | null, visible: boolean): DrawingLevel {
  return {
    coeff,
    visible,
    color: hue === null ? primary() : paletteColor(HUE[hue]),
    text: null,
  };
}

function ratio(
  coeff1: number,
  coeff2: number,
  hue: Hue | null,
  visible: boolean
): DrawingRatioLevel {
  return {
    coeff1,
    coeff2,
    visible,
    color: hue === null ? primary() : paletteColor(HUE[hue]),
  };
}

/** Fib retracement levels (TradingView docs): coefficient, hue, shown. */
const FIB_RETRACEMENT_LEVELS: ReadonlyArray<readonly [number, Hue, boolean]> = [
  [0, "gray", true],
  [0.236, "red", true],
  [0.382, "orange", true],
  [0.5, "green", true],
  [0.618, "teal", true],
  [0.786, "cyan", true],
  [1, "gray", true],
  [1.618, "blue", true],
  [2.618, "red", true],
  [3.618, "purple", true],
  [4.236, "pink", true],
  [1.272, "orange", false],
  [1.414, "red", false],
  [2.272, "orange", false],
  [2.414, "green", false],
  [2, "teal", false],
  [3, "cyan", false],
  [3.272, "gray", false],
  [3.414, "blue", false],
  [4, "red", false],
  [4.272, "purple", false],
  [4.414, "pink", false],
  [4.618, "orange", false],
  [4.764, "teal", false],
];

/** The retracement's hue of `coeff`; `null` (primary) for a coefficient it does not have. */
function fibHue(coeff: number): Hue | null {
  return FIB_RETRACEMENT_LEVELS.find(([value]) => value === coeff)?.[1] ?? null;
}

/** Shown levels at the retracement's hues. */
function fibLevels(coeffs: readonly number[]): DrawingLevel[] {
  return coeffs.map((coeff) => level(coeff, fibHue(coeff), true));
}

/** Pitchfork levels (TradingView docs). */
const PITCHFORK_LEVELS: ReadonlyArray<readonly [number, Hue, boolean]> = [
  [0.25, "orange", false],
  [0.382, "green", false],
  [0.5, "teal", true],
  [0.618, "teal", false],
  [0.75, "cyan", false],
  [1, "blue", true],
  [1.5, "purple", false],
  [1.75, "pink", false],
  [2, "red", false],
];

/**
 * Gann square price and time levels (TradingView docs). That the Gann box uses the
 * same levels is unverified.
 */
const GANN_LEVELS: ReadonlyArray<readonly [number, Hue]> = [
  [0, "gray"],
  [0.25, "orange"],
  [0.382, "cyan"],
  [0.5, "green"],
  [0.618, "teal"],
  [0.75, "blue"],
  [1, "gray"],
];

/** Gann fan levels (TradingView docs), all shown. */
const GANN_FAN_LEVELS: ReadonlyArray<readonly [number, number, Hue]> = [
  [1, 8, "orange"],
  [1, 4, "teal"],
  [1, 3, "green"],
  [1, 2, "teal"],
  [1, 1, "cyan"],
  [2, 1, "blue"],
  [3, 1, "purple"],
  [4, 1, "pink"],
  [8, 1, "red"],
];

/** Gann square arcs (unverified); TradingView's default is not known, so they start hidden. */
const GANN_ARCS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [1, 1],
  [1.5, 0],
  [2, 0],
  [2, 1],
  [3, 0],
  [3, 1],
  [4, 0],
  [4, 1],
  [5, 0],
  [5, 1],
];

/** Fib time zone levels (TradingView docs), all shown. */
const FIB_TIME_ZONE_LEVELS: ReadonlyArray<readonly [number, Hue]> = [
  [0, "gray"],
  [1, "blue"],
  [2, "blue"],
  [3, "blue"],
  [5, "blue"],
  [8, "blue"],
  [13, "blue"],
  [21, "blue"],
  [34, "blue"],
  [55, "blue"],
  [89, "blue"],
];

/** Level sets of the Fibonacci tools without their own documented list (unverified). */
const FIB_FAN_COEFFS = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
const FIB_TIME_COEFFS = [
  0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.382, 2.618, 3, 3.618, 4.236,
];
const FIB_CIRCLE_COEFFS = [
  0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618, 3.618, 4.236,
];
const FIB_WEDGE_COEFFS = [0.236, 0.382, 0.5, 0.618, 0.786, 1];

/** The levels a v1 Fib retracement drew (all in the primary colour). */
const LEGACY_FIB_COEFFS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

function retracementLevels(): DrawingLevel[] {
  return FIB_RETRACEMENT_LEVELS.map(([coeff, hue, visible]) =>
    level(coeff, hue, visible)
  );
}

function pitchforkLevels(): DrawingLevel[] {
  return PITCHFORK_LEVELS.map(([coeff, hue, visible]) =>
    level(coeff, hue, visible)
  );
}

function gannLevels(): DrawingLevel[] {
  return GANN_LEVELS.map(([coeff, hue]) => level(coeff, hue, true));
}

function gannFanLevels(): DrawingRatioLevel[] {
  return GANN_FAN_LEVELS.map(([coeff1, coeff2, hue]) =>
    ratio(coeff1, coeff2, hue, true)
  );
}

function assertNever(value: never): never {
  throw new Error(`Unexpected drawing tool: ${String(value)}`);
}

export function segmentDefaults(tool: SegmentTool): SegmentProperties {
  const base: SegmentProperties = {
    stroke: stroke(2),
    extendLeft: false,
    extendRight: false,
    leftEnd: "normal",
    rightEnd: "normal",
    text: text(14, "center", "bottom"),
    stats: {
      priceRange: false,
      percentChange: false,
      ticksChange: false,
      barsRange: false,
      dateTimeRange: false,
      distance: false,
      angle: false,
    },
    statsPosition: "right",
    alwaysShowStats: false,
    showMiddlePoint: false,
    showPriceLabels: false,
  };
  switch (tool) {
    case "trendLine":
    case "trendAngle":
      return base;
    case "ray":
      return { ...base, extendRight: true };
    case "extendedLine":
      return { ...base, extendLeft: true, extendRight: true };
    case "infoLine":
      return {
        ...base,
        stats: {
          ...base.stats,
          priceRange: true,
          percentChange: true,
          barsRange: true,
          dateTimeRange: true,
          distance: true,
          angle: true,
        },
        alwaysShowStats: true,
      };
    case "arrow":
      return { ...base, rightEnd: "arrow" };
    default:
      return assertNever(tool);
  }
}

export function levelLineDefaults(tool: LevelLineTool): LevelLineProperties {
  switch (tool) {
    // Unverified: width 1 (the horizontal ray as the horizontal line).
    case "horizontalLine":
    case "horizontalRay":
      return {
        stroke: stroke(1),
        text: text(12, "center", "middle"),
        showAxisLabel: true,
      };
    case "verticalLine":
    case "crossLine":
      return {
        stroke: stroke(2),
        text: text(14, "center", "middle"),
        showAxisLabel: true,
      };
    default:
      return assertNever(tool);
  }
}

export function parallelChannelDefaults(): ParallelChannelProperties {
  return {
    stroke: stroke(2),
    midline: { visible: true, stroke: stroke(1, "dashed") },
    fill: fill(true, primary(0.2)),
    extendLeft: false,
    extendRight: false,
    label: { ...text(14, "left", "bottom"), visible: false },
  };
}

export function regressionTrendDefaults(): RegressionTrendProperties {
  return {
    inputs: {
      source: "close",
      upperDeviation: 2,
      lowerDeviation: -2,
      useUpper: true,
      useLower: true,
    },
    baseLine: { visible: true, stroke: stroke(1, "dashed") },
    upLine: { visible: true, stroke: stroke(1) },
    downLine: { visible: true, stroke: stroke(1) },
    fill: fill(true, primary(0.2)),
    extendLines: false,
    showPearsonsR: true,
  };
}

export function channelDefaults(tool: ChannelTool): ChannelProperties {
  switch (tool) {
    case "flatTopBottom":
    case "disjointChannel":
      return {
        stroke: stroke(2),
        fill: fill(true, primary(0.2)),
        extendLeft: false,
        extendRight: false,
        label: { ...text(14, "left", "bottom"), visible: false },
      };
    default:
      return assertNever(tool);
  }
}

export function pitchforkDefaults(tool: PitchforkTool): PitchforkProperties {
  switch (tool) {
    case "pitchfork":
    case "schiffPitchfork":
    case "modifiedSchiffPitchfork":
    case "insidePitchfork":
      return {
        median: {
          visible: true,
          stroke: stroke(2, "solid", paletteColor(HUE.red)),
        },
        levels: pitchforkLevels(),
        levelsStroke: { width: 2, style: "solid" },
        fill: { visible: true, opacity: 0.2 },
        extendLines: false,
      };
    default:
      return assertNever(tool);
  }
}

function fibBase(): FibProperties {
  return {
    levels: retracementLevels(),
    levelsStroke: { width: 2, style: "solid" },
    trendLine: {
      visible: true,
      stroke: stroke(2, "dashed", paletteColor(HUE.gray)),
    },
    fill: { visible: true, opacity: 0.2 },
    reverse: false,
    showCoeffs: true,
    showPrices: true,
    showText: true,
    coeffsAsPercents: false,
    fibLevelsBasedOnLogScale: false,
    extendLines: false,
    extendLinesLeft: false,
    horzLabelsAlign: "left",
    vertLabelsAlign: "middle",
    labelFontSize: 12,
    showGrid: false,
    fullCircles: false,
    counterClockwise: false,
  };
}

export function fibDefaults(tool: FibTool): FibProperties {
  const base = fibBase();
  switch (tool) {
    case "fibRetracement":
    case "trendBasedFibExtension":
    case "fibChannel":
      return base;
    case "fibTimeZone":
      return {
        ...base,
        levels: FIB_TIME_ZONE_LEVELS.map(([coeff, hue]) =>
          level(coeff, hue, true)
        ),
        trendLine: {
          ...base.trendLine,
          stroke: { ...base.trendLine.stroke, width: 1 },
        },
        fill: { ...base.fill, visible: false },
        horzLabelsAlign: "right",
        vertLabelsAlign: "bottom",
      };
    case "trendBasedFibTime":
      return {
        ...base,
        levels: fibLevels(FIB_TIME_COEFFS),
        trendLine: {
          ...base.trendLine,
          stroke: { ...base.trendLine.stroke, width: 1 },
        },
        fill: { ...base.fill, visible: false },
        horzLabelsAlign: "right",
        vertLabelsAlign: "bottom",
      };
    case "fibSpeedResistanceFan":
      return { ...base, levels: fibLevels(FIB_FAN_COEFFS), showGrid: true };
    case "fibCircles":
    case "fibSpeedResistanceArcs":
      return { ...base, levels: fibLevels(FIB_CIRCLE_COEFFS) };
    case "fibSpiral":
      return { ...base, levels: [] };
    case "fibWedge":
      return { ...base, levels: fibLevels(FIB_WEDGE_COEFFS) };
    case "pitchfan":
      return { ...base, levels: pitchforkLevels() };
    default:
      return assertNever(tool);
  }
}

export function gannDefaults(tool: GannTool): GannProperties {
  const base: GannProperties = {
    priceLevels: gannLevels(),
    timeLevels: gannLevels(),
    fanLevels: [],
    arcs: [],
    levelsStroke: { width: 2, style: "solid" },
    showAngles: false,
    fill: { visible: true, opacity: 0.2 },
    reverse: false,
    showLabels: true,
  };
  switch (tool) {
    case "gannBox":
      return base;
    case "gannSquareFixed":
    case "gannSquare":
      return {
        ...base,
        fanLevels: gannFanLevels(),
        arcs: GANN_ARCS.map(([coeff1, coeff2]) =>
          ratio(coeff1, coeff2, null, false)
        ),
      };
    case "gannFan":
      return {
        ...base,
        priceLevels: [],
        timeLevels: [],
        fanLevels: gannFanLevels(),
      };
    default:
      return assertNever(tool);
  }
}

export function patternDefaults(tool: PatternTool): PatternProperties {
  switch (tool) {
    case "xabcdPattern":
    case "cypherPattern":
    case "headAndShoulders":
    case "abcdPattern":
    case "trianglePattern":
    case "threeDrives":
      return {
        stroke: stroke(2),
        fill: fill(true, primary(0.15)),
        textStyle: textStyle(12),
        showRatios: true,
      };
    default:
      return assertNever(tool);
  }
}

export function elliottDefaults(tool: ElliottTool): ElliottProperties {
  switch (tool) {
    case "elliottImpulse":
    case "elliottCorrection":
    case "elliottTriangle":
    case "elliottDoubleCombo":
    case "elliottTripleCombo":
      return { degree: 7, showWave: true, stroke: stroke(2) };
    default:
      return assertNever(tool);
  }
}

export function cycleDefaults(tool: CycleTool): CycleProperties {
  switch (tool) {
    case "timeCycles":
      return { stroke: stroke(2), fill: fill(true, primary(0.2)) };
    case "cyclicLines":
    case "sineLine":
      return { stroke: stroke(2), fill: fill(false, primary(0.2)) };
    default:
      return assertNever(tool);
  }
}

export function riskRewardDefaults(tool: PositionTool): RiskRewardProperties {
  switch (tool) {
    case "longPosition":
    case "shortPosition":
      return {
        inputs: {
          accountSize: 1000,
          lotSize: 1,
          risk: 25,
          riskDisplayMode: "percents",
          leverage: null,
          qtyPrecision: null,
        },
        stroke: stroke(1),
        profitFill: fill(true, themeColor("long", 0.2)),
        stopFill: fill(true, themeColor("short", 0.2)),
        textStyle: textStyle(12),
        compact: false,
        alwaysShowStats: false,
        showPriceLabels: true,
        fillLabelBackground: true,
        drawBorder: false,
      };
    default:
      return assertNever(tool);
  }
}

export function positionForecastDefaults(): PositionForecastProperties {
  return {
    stroke: stroke(2),
    sourceColor: primary(),
    targetColor: primary(),
    successColor: themeColor("long", 0.9),
    failureColor: themeColor("short", 0.9),
    intermediateColor: themeColor("border", 0.9),
  };
}

export function barsPatternDefaults(): BarsPatternProperties {
  return {
    mode: "hlBars",
    mirrored: false,
    flipped: false,
    color: primary(),
    snapshot: null,
  };
}

export function ghostFeedDefaults(): GhostFeedProperties {
  return {
    averageHL: 20,
    variance: 50,
    seed: 0,
    candle: {
      upColor: themeColor("long"),
      downColor: themeColor("short"),
      borderUpColor: themeColor("long"),
      borderDownColor: themeColor("short"),
      wickColor: themeColor("border"),
      drawBorder: true,
      drawWick: true,
    },
    opacity: 0.5,
  };
}

export function sectorDefaults(): SectorProperties {
  return {
    stroke: stroke(2),
    fill: fill(true, primary(0.2)),
    text: text(14, "center", "middle"),
  };
}

export function anchoredVwapDefaults(): AnchoredVwapProperties {
  return {
    inputs: {
      source: "hlc3",
      bandsMode: "stdev",
      bands: [
        { enabled: true, multiplier: 1 },
        { enabled: false, multiplier: 2 },
        { enabled: false, multiplier: 3 },
      ],
    },
    vwapStroke: stroke(1),
    upperStroke: stroke(1),
    lowerStroke: stroke(1),
    areaFill: fill(true, primary(0.05)),
  };
}

export function volumeProfileDefaults(
  tool: VolumeProfileTool
): VolumeProfileProperties {
  switch (tool) {
    case "fixedRangeVolumeProfile":
    case "anchoredVolumeProfile":
      return {
        inputs: {
          rowsLayout: "rows",
          rowSize: 24,
          volume: "upDown",
          valueAreaVolume: 70,
          extendRight: false,
        },
        style: {
          widthPercent: 30,
          placement: "right",
          upColor: themeColor("long", 0.3),
          downColor: themeColor("short", 0.3),
          valueAreaUpColor: themeColor("long", 0.7),
          valueAreaDownColor: themeColor("short", 0.7),
          poc: { visible: true, stroke: stroke(1) },
          valueAreaLines: { visible: false, stroke: stroke(1) },
          boxFill: fill(false, primary(0.05)),
        },
      };
    default:
      return assertNever(tool);
  }
}

export function rangeDefaults(tool: RangeTool): RangeProperties {
  const none = {
    priceRange: false,
    percentChange: false,
    ticksChange: false,
    barsRange: false,
    dateTimeRange: false,
    volume: false,
  };
  const base: RangeProperties = {
    stroke: stroke(2),
    border: { visible: false, width: 1 },
    fill: fill(true, primary(0.4)),
    extend: false,
    stats: none,
    label: {
      fontSize: 12,
      background: fill(true, themeColor("background", 0.85)),
    },
    customText: { ...text(12, "center", "bottom"), visible: false },
  };
  switch (tool) {
    case "priceRange":
      return {
        ...base,
        stats: {
          ...none,
          priceRange: true,
          percentChange: true,
          ticksChange: true,
        },
      };
    case "dateRange":
      return {
        ...base,
        stats: { ...none, barsRange: true, dateTimeRange: true, volume: true },
      };
    case "dateAndPriceRange":
      return {
        ...base,
        stats: {
          priceRange: true,
          percentChange: true,
          ticksChange: true,
          barsRange: true,
          dateTimeRange: true,
          volume: true,
        },
      };
    default:
      return assertNever(tool);
  }
}

export function brushDefaults(tool: BrushTool): BrushProperties {
  switch (tool) {
    case "brush":
      return {
        stroke: stroke(2),
        smooth: 5,
        fill: fill(false, primary(0.5)),
        leftEnd: "normal",
        rightEnd: "normal",
      };
    case "highlighter":
      return {
        stroke: stroke(20, "solid", primary(0.2)),
        smooth: 5,
        fill: fill(false, primary(0.2)),
        leftEnd: "normal",
        rightEnd: "normal",
      };
    default:
      return assertNever(tool);
  }
}

export function arrowMarkDefaults(tool: ArrowMarkTool): ArrowMarkProperties {
  const base = { text: text(14, "center", "bottom"), size: 24 };
  switch (tool) {
    case "arrowMarker":
      return { ...base, color: primary() };
    case "arrowMarkUp":
      return { ...base, color: themeColor("long") };
    case "arrowMarkDown":
      return { ...base, color: themeColor("short") };
    default:
      return assertNever(tool);
  }
}

export function shapeDefaults(tool: ShapeTool): ShapeProperties {
  const base: ShapeProperties = {
    stroke: stroke(2),
    fill: fill(true, primary(0.2)),
    text: text(14, "center", "middle"),
    extendLeft: false,
    extendRight: false,
  };
  switch (tool) {
    case "rectangle":
      // The rectangle's border is 1 px wide (unverified).
      return { ...base, stroke: stroke(1) };
    case "rotatedRectangle":
    case "circle":
    case "ellipse":
    case "triangle":
    case "arc":
      return base;
    case "curve":
    case "doubleCurve":
      return { ...base, fill: { ...base.fill, visible: false } };
    default:
      return assertNever(tool);
  }
}

export function pathDefaults(tool: PathTool): PathProperties {
  switch (tool) {
    case "path":
      return {
        stroke: stroke(2),
        fill: fill(false, primary(0.2)),
        leftEnd: "normal",
        rightEnd: "arrow",
      };
    case "polyline":
      return {
        stroke: stroke(2),
        fill: fill(true, primary(0.2)),
        leftEnd: "normal",
        rightEnd: "normal",
      };
    default:
      return assertNever(tool);
  }
}

export function textBlockDefaults(tool: TextBlockTool): TextBlockProperties {
  const base: TextBlockProperties = {
    text: text(14, "left", "top"),
    background: fill(false, primary(0.3)),
    border: { visible: false, color: themeColor("border") },
    wordWrap: false,
    wordWrapWidth: 200,
    fixedSize: true,
    markerColor: primary(),
    emoji: null,
  };
  switch (tool) {
    case "textNote":
      return base;
    case "note":
    case "priceNote":
    case "pin":
    case "callout":
    case "comment":
    case "priceLabel":
    case "signpost":
    case "flagMark":
      return { ...base, background: { ...base.background, visible: true } };
    default:
      return assertNever(tool);
  }
}

export function tableDefaults(): TableProperties {
  return {
    rows: 2,
    columns: 2,
    cells: [
      ["", ""],
      ["", ""],
    ],
    textStyle: textStyle(14),
    cellFill: fill(true, themeColor("background")),
    border: { visible: true, color: themeColor("border"), width: 1 },
  };
}

export function imageDefaults(): ImageProperties {
  return { source: null, opacity: 1 };
}

export function glyphDefaults(tool: GlyphTool): GlyphProperties {
  switch (tool) {
    case "emoji":
    case "icon":
      return { glyph: "", color: primary(), size: 40, angle: 0 };
    default:
      return assertNever(tool);
  }
}

/** TradingView's defaults of every family: the properties of a new drawing. */
export const DRAWING_DEFAULTS: DrawingPropertySource = {
  segment: segmentDefaults,
  levelLine: levelLineDefaults,
  parallelChannel: parallelChannelDefaults,
  regressionTrend: regressionTrendDefaults,
  channel: channelDefaults,
  pitchfork: pitchforkDefaults,
  fib: fibDefaults,
  gann: gannDefaults,
  pattern: patternDefaults,
  elliott: elliottDefaults,
  cycle: cycleDefaults,
  riskReward: riskRewardDefaults,
  positionForecast: positionForecastDefaults,
  barsPattern: barsPatternDefaults,
  ghostFeed: ghostFeedDefaults,
  sector: sectorDefaults,
  anchoredVwap: anchoredVwapDefaults,
  volumeProfile: volumeProfileDefaults,
  range: rangeDefaults,
  brush: brushDefaults,
  arrowMark: arrowMarkDefaults,
  shape: shapeDefaults,
  path: pathDefaults,
  textBlock: textBlockDefaults,
  table: tableDefaults,
  image: imageDefaults,
  glyph: glyphDefaults,
};

// ---------------------------------------------------------------------------------------------
// Today's look of the v1 tools: the theme primary at the library's default width 1, solid,
// no stats; the rectangle filled at 0.25; the retracement's seven levels; the text note box.
// ---------------------------------------------------------------------------------------------

/** Library text size of the v1 drawings (klinecharts' default overlay text size). */
const LEGACY_TEXT_SIZE = 12;

export function legacySegmentProperties(
  tool: "trendLine" | "ray"
): SegmentProperties {
  return {
    ...segmentDefaults(tool),
    stroke: stroke(1),
    text: text(LEGACY_TEXT_SIZE, "center", "bottom"),
  };
}

export function legacyLevelLineProperties(
  tool: "horizontalLine" | "horizontalRay" | "verticalLine"
): LevelLineProperties {
  return {
    ...levelLineDefaults(tool),
    stroke: stroke(1),
    text: text(LEGACY_TEXT_SIZE, "center", "middle"),
    showAxisLabel: true,
  };
}

export function legacyRectangleProperties(): ShapeProperties {
  return {
    ...shapeDefaults("rectangle"),
    stroke: stroke(1),
    fill: fill(true, primary(0.25)),
  };
}

export function legacyFibRetracementProperties(): FibProperties {
  return {
    ...fibBase(),
    levels: FIB_RETRACEMENT_LEVELS.map(([coeff]) =>
      level(coeff, null, LEGACY_FIB_COEFFS.includes(coeff))
    ),
    levelsStroke: { width: 1, style: "solid" },
    trendLine: { visible: true, stroke: stroke(1, "dashed") },
    fill: { visible: false, opacity: 0.2 },
    horzLabelsAlign: "left",
    vertLabelsAlign: "top",
    labelFontSize: LEGACY_TEXT_SIZE,
  };
}

/** A v1 text note: one line in a box of the chart background with a primary border. */
export function legacyTextNoteProperties(content: string): TextBlockProperties {
  return {
    ...textBlockDefaults("textNote"),
    text: {
      content,
      style: textStyle(LEGACY_TEXT_SIZE),
      horzAlign: "left",
      vertAlign: "bottom",
    },
    background: fill(true, themeColor("background", 0.85)),
    border: { visible: true, color: primary() },
  };
}
