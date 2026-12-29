import type {
  ActionCallback,
  ActionType,
  KLineData,
  Nullable,
  Overlay,
  OverlayCreate,
  OverlayFilter,
  OverlayMode,
} from "klinecharts";

import type {
  ChartDrawingCursor,
  ChartPriceSource,
  IntervalVisibility,
} from "../types/client/chart";
import type { ChartColor } from "../types/client/color";

/** A drawing point: bar open time (ms) and price. Never a data index. */
export type ChartDrawingPoint = { timestamp: number; value: number };

// ---------------------------------------------------------------------------------------------
// Saved drawings (stored document version 2): every tool of the left drawing toolbar.
// ---------------------------------------------------------------------------------------------

/** Trend tools drawn as a segment between two points (and the Arrow of Geometric shapes). */
export type SegmentTool =
  | "trendLine"
  | "ray"
  | "infoLine"
  | "extendedLine"
  | "trendAngle"
  | "arrow";
/** Lines through one point. */
export type LevelLineTool =
  | "horizontalLine"
  | "horizontalRay"
  | "verticalLine"
  | "crossLine";
export type ChannelTool = "flatTopBottom" | "disjointChannel";
export type PitchforkTool =
  | "pitchfork"
  | "schiffPitchfork"
  | "modifiedSchiffPitchfork"
  | "insidePitchfork";
export type FibTwoPointTool =
  | "fibRetracement"
  | "fibTimeZone"
  | "fibSpeedResistanceFan"
  | "fibCircles"
  | "fibSpiral"
  | "fibSpeedResistanceArcs";
export type FibThreePointTool =
  | "trendBasedFibExtension"
  | "fibChannel"
  | "trendBasedFibTime"
  | "fibWedge"
  | "pitchfan";
export type FibTool = FibTwoPointTool | FibThreePointTool;
export type GannTool = "gannBox" | "gannSquareFixed" | "gannSquare" | "gannFan";
export type PatternFourPointTool = "abcdPattern" | "trianglePattern";
export type PatternFivePointTool = "xabcdPattern" | "cypherPattern";
export type PatternSevenPointTool = "headAndShoulders" | "threeDrives";
export type PatternTool =
  | PatternFourPointTool
  | PatternFivePointTool
  | PatternSevenPointTool;
export type ElliottFourPointTool = "elliottCorrection" | "elliottDoubleCombo";
export type ElliottSixPointTool =
  | "elliottImpulse"
  | "elliottTriangle"
  | "elliottTripleCombo";
export type ElliottTool = ElliottFourPointTool | ElliottSixPointTool;
export type CycleTool = "cyclicLines" | "timeCycles" | "sineLine";
export type PositionTool = "longPosition" | "shortPosition";
export type VolumeProfileTool =
  | "fixedRangeVolumeProfile"
  | "anchoredVolumeProfile";
export type RangeTool = "priceRange" | "dateRange" | "dateAndPriceRange";
export type BrushTool = "brush" | "highlighter";
export type ArrowMarkOnePointTool = "arrowMarkUp" | "arrowMarkDown";
export type ArrowMarkTool = "arrowMarker" | ArrowMarkOnePointTool;
export type ShapeTwoPointTool = "rectangle" | "circle";
export type ShapeThreePointTool =
  | "rotatedRectangle"
  | "ellipse"
  | "triangle"
  | "arc"
  | "curve";
export type ShapeTool = ShapeTwoPointTool | ShapeThreePointTool | "doubleCurve";
export type PathTool = "path" | "polyline";
export type TextBlockOnePointTool =
  | "textNote"
  | "note"
  | "pin"
  | "comment"
  | "priceLabel"
  | "signpost"
  | "flagMark";
export type TextBlockTwoPointTool = "priceNote" | "callout";
export type TextBlockTool = TextBlockOnePointTool | TextBlockTwoPointTool;
export type GlyphTool = "emoji" | "icon";

/**
 * A saved drawing tool: our semantic name, never a klinecharts overlay name. Every tool of the
 * left toolbar is defined here up front, so storage keeps the drawings of a tool whose family
 * is not drawn yet. Cursors, the eraser, measure, zoom and the Simulation forecast are not saved.
 */
export type DrawingTool =
  | SegmentTool
  | LevelLineTool
  | "parallelChannel"
  | "regressionTrend"
  | ChannelTool
  | PitchforkTool
  | FibTool
  | GannTool
  | PatternTool
  | ElliottTool
  | CycleTool
  | PositionTool
  | "positionForecast"
  | "barsPattern"
  | "ghostFeed"
  | "sector"
  | "anchoredVwap"
  | VolumeProfileTool
  | RangeTool
  | BrushTool
  | ArrowMarkTool
  | ShapeTool
  | PathTool
  | TextBlockTool
  | "table"
  | "image"
  | GlyphTool;

/** The pane a drawing is drawn on. `indicatorId` is `ChartSettingsIndicator.id`, never a pane id. */
export type DrawingPane =
  | { kind: "candle" }
  | { kind: "indicator"; indicatorId: string };

/**
 * The charts a drawing shows on: every chart of the symbol (`global`, today's behaviour), the
 * charts of one multi-chart layout, or one chart (its `chartSettingName`).
 */
export type DrawingSync =
  | { kind: "global" }
  | { kind: "layout"; layoutId: string }
  | { kind: "chart"; chartId: string };

/** A named group a stored drawing belongs to. */
export type DrawingGroup = { id: string; name: string };

export type DrawingLineStyle = "solid" | "dashed" | "dotted";

/** A line: colour, width (px) and style. */
export type DrawingStroke = {
  color: ChartColor;
  width: number;
  style: DrawingLineStyle;
};

/** A filled area; the colour's opacity is the fill transparency. */
export type DrawingFill = { visible: boolean; color: ChartColor };

/** A fill whose colour comes from the levels; `opacity` is 0 (transparent) to 1. */
export type DrawingLevelFill = { visible: boolean; opacity: number };

/** A line that can be hidden (median, middle line, regression lines). */
export type DrawingToggledStroke = { visible: boolean; stroke: DrawingStroke };

/** Width and style shared by the lines of a level tool. */
export type DrawingLevelsStroke = { width: number; style: DrawingLineStyle };

export type DrawingTextStyle = {
  color: ChartColor;
  /** Font size (px). */
  size: number;
  bold: boolean;
  italic: boolean;
};

export type DrawingHorzAlign = "left" | "center" | "right";
export type DrawingVertAlign = "top" | "middle" | "bottom";

/** Text of a drawing: its content (may be multiline; empty = none) and how it is drawn. */
export type DrawingText = {
  content: string;
  style: DrawingTextStyle;
  horzAlign: DrawingHorzAlign;
  vertAlign: DrawingVertAlign;
};

/** A text label that can be hidden (channel labels). */
export type DrawingLabel = DrawingText & { visible: boolean };

/** One level of a level tool; `text` is the level's own caption. */
export type DrawingLevel = {
  coeff: number;
  visible: boolean;
  color: ChartColor;
  text: string | null;
};

/** A Gann ratio level (`coeff1` x `coeff2`, for example 1x8). */
export type DrawingRatioLevel = {
  coeff1: number;
  coeff2: number;
  visible: boolean;
  color: ChartColor;
};

export type DrawingLineEnd = "normal" | "arrow";

export type SegmentStats = {
  priceRange: boolean;
  percentChange: boolean;
  /** Change in ticks (TradingView "pips"); needs the symbol's tick size. */
  ticksChange: boolean;
  barsRange: boolean;
  dateTimeRange: boolean;
  distance: boolean;
  angle: boolean;
};

export type SegmentProperties = {
  stroke: DrawingStroke;
  extendLeft: boolean;
  extendRight: boolean;
  leftEnd: DrawingLineEnd;
  rightEnd: DrawingLineEnd;
  text: DrawingText;
  stats: SegmentStats;
  statsPosition: DrawingHorzAlign;
  alwaysShowStats: boolean;
  showMiddlePoint: boolean;
  showPriceLabels: boolean;
};

export type LevelLineProperties = {
  stroke: DrawingStroke;
  text: DrawingText;
  /** The price label (horizontal lines), the time label (vertical line) or both (crossline). */
  showAxisLabel: boolean;
};

export type ParallelChannelProperties = {
  stroke: DrawingStroke;
  midline: DrawingToggledStroke;
  fill: DrawingFill;
  extendLeft: boolean;
  extendRight: boolean;
  label: DrawingLabel;
};

export type RegressionTrendProperties = {
  inputs: {
    source: ChartPriceSource;
    upperDeviation: number;
    lowerDeviation: number;
    useUpper: boolean;
    useLower: boolean;
  };
  baseLine: DrawingToggledStroke;
  upLine: DrawingToggledStroke;
  downLine: DrawingToggledStroke;
  fill: DrawingFill;
  extendLines: boolean;
  showPearsonsR: boolean;
};

export type ChannelProperties = {
  stroke: DrawingStroke;
  fill: DrawingFill;
  extendLeft: boolean;
  extendRight: boolean;
  label: DrawingLabel;
};

export type PitchforkProperties = {
  median: DrawingToggledStroke;
  levels: DrawingLevel[];
  levelsStroke: DrawingLevelsStroke;
  fill: DrawingLevelFill;
  extendLines: boolean;
};

export type FibProperties = {
  levels: DrawingLevel[];
  levelsStroke: DrawingLevelsStroke;
  trendLine: DrawingToggledStroke;
  fill: DrawingLevelFill;
  reverse: boolean;
  showCoeffs: boolean;
  showPrices: boolean;
  showText: boolean;
  coeffsAsPercents: boolean;
  fibLevelsBasedOnLogScale: boolean;
  /** Extend the level lines to the right. */
  extendLines: boolean;
  extendLinesLeft: boolean;
  horzLabelsAlign: DrawingHorzAlign;
  vertLabelsAlign: DrawingVertAlign;
  labelFontSize: number;
  /** Fib speed resistance fan: the price and time grid. */
  showGrid: boolean;
  /** Fib speed resistance arcs: whole circles. */
  fullCircles: boolean;
  /** Fib spiral: counter-clockwise. */
  counterClockwise: boolean;
};

export type GannProperties = {
  priceLevels: DrawingLevel[];
  timeLevels: DrawingLevel[];
  fanLevels: DrawingRatioLevel[];
  arcs: DrawingRatioLevel[];
  levelsStroke: DrawingLevelsStroke;
  /** Gann box: the diagonals. */
  showAngles: boolean;
  fill: DrawingLevelFill;
  reverse: boolean;
  showLabels: boolean;
};

export type PatternProperties = {
  stroke: DrawingStroke;
  fill: DrawingFill;
  textStyle: DrawingTextStyle;
  showRatios: boolean;
};

export type ElliottProperties = {
  /** Index into the Elliott degree table (`drawings/geometry/elliottWaves.ts`). */
  degree: number;
  showWave: boolean;
  stroke: DrawingStroke;
};

export type CycleProperties = { stroke: DrawingStroke; fill: DrawingFill };

export type RiskRewardProperties = {
  inputs: {
    accountSize: number;
    lotSize: number;
    risk: number;
    riskDisplayMode: "percents" | "money";
    /** `null`: no leverage limit on the quantity. */
    leverage: number | null;
    /** Quantity decimals; `null`: not rounded. */
    qtyPrecision: number | null;
  };
  stroke: DrawingStroke;
  profitFill: DrawingFill;
  stopFill: DrawingFill;
  textStyle: DrawingTextStyle;
  compact: boolean;
  alwaysShowStats: boolean;
  showPriceLabels: boolean;
  fillLabelBackground: boolean;
  drawBorder: boolean;
};

export type PositionForecastProperties = {
  stroke: DrawingStroke;
  sourceColor: ChartColor;
  targetColor: ChartColor;
  successColor: ChartColor;
  failureColor: ChartColor;
  intermediateColor: ChartColor;
};

export type BarsPatternMode =
  | "hlBars"
  | "ocBars"
  | "lineOpen"
  | "lineHigh"
  | "lineLow"
  | "lineClose";

/** A copied bar, relative to the first copied open (prices divided by it). */
export type BarsPatternBar = {
  open: number;
  high: number;
  low: number;
  close: number;
};

export type BarsPatternProperties = {
  mode: BarsPatternMode;
  mirrored: boolean;
  flipped: boolean;
  color: ChartColor;
  /** The source bars, taken when the pattern is drawn; `null` until then. */
  snapshot: { timeframe: number; bars: BarsPatternBar[] } | null;
};

export type GhostFeedProperties = {
  averageHL: number;
  variance: number;
  /** uint32 seed of the synthetic bars. */
  seed: number;
  candle: {
    upColor: ChartColor;
    downColor: ChartColor;
    borderUpColor: ChartColor;
    borderDownColor: ChartColor;
    wickColor: ChartColor;
    drawBorder: boolean;
    drawWick: boolean;
  };
  /** Opacity of the synthetic bars, 0 to 1. */
  opacity: number;
};

export type SectorProperties = {
  stroke: DrawingStroke;
  fill: DrawingFill;
  text: DrawingText;
};

export type AnchoredVwapBand = { enabled: boolean; multiplier: number };

export type AnchoredVwapProperties = {
  inputs: {
    source: ChartPriceSource;
    bandsMode: "stdev" | "percentage";
    bands: AnchoredVwapBand[];
  };
  vwapStroke: DrawingStroke;
  upperStroke: DrawingStroke;
  lowerStroke: DrawingStroke;
  areaFill: DrawingFill;
};

export type VolumeProfileProperties = {
  inputs: {
    rowsLayout: "rows" | "ticksPerRow";
    rowSize: number;
    volume: "upDown" | "total" | "delta";
    /** Value area volume, percent. */
    valueAreaVolume: number;
    /** Fixed range only. */
    extendRight: boolean;
  };
  style: {
    /** Histogram width, percent of the box. */
    widthPercent: number;
    placement: "left" | "right";
    upColor: ChartColor;
    downColor: ChartColor;
    valueAreaUpColor: ChartColor;
    valueAreaDownColor: ChartColor;
    poc: DrawingToggledStroke;
    valueAreaLines: DrawingToggledStroke;
    boxFill: DrawingFill;
  };
};

export type RangeStats = {
  priceRange: boolean;
  percentChange: boolean;
  ticksChange: boolean;
  barsRange: boolean;
  dateTimeRange: boolean;
  volume: boolean;
};

export type RangeProperties = {
  stroke: DrawingStroke;
  border: { visible: boolean; width: number };
  fill: DrawingFill;
  /** Price range: stretch horizontally; date range: vertically. */
  extend: boolean;
  stats: RangeStats;
  label: { fontSize: number; background: DrawingFill };
  customText: DrawingLabel;
};

export type ShapeProperties = {
  /** The border. */
  stroke: DrawingStroke;
  fill: DrawingFill;
  /** Text inside (rectangle, circle, ellipse). */
  text: DrawingText;
  /** Rectangle only. */
  extendLeft: boolean;
  extendRight: boolean;
};

export type PathProperties = {
  stroke: DrawingStroke;
  /** Polyline only. */
  fill: DrawingFill;
  /** Path only. */
  leftEnd: DrawingLineEnd;
  rightEnd: DrawingLineEnd;
};

export type BrushProperties = {
  stroke: DrawingStroke;
  smooth: number;
  /** Brush only. */
  fill: DrawingFill;
  leftEnd: DrawingLineEnd;
  rightEnd: DrawingLineEnd;
};

export type ArrowMarkProperties = {
  color: ChartColor;
  text: DrawingText;
  /** Glyph size (px). */
  size: number;
};

export type TextBlockProperties = {
  text: DrawingText;
  background: DrawingFill;
  border: { visible: boolean; color: ChartColor };
  wordWrap: boolean;
  /** Wrap width (px). */
  wordWrapWidth: number;
  /** The text keeps its size when the chart zooms. */
  fixedSize: boolean;
  /** Colour of the tool's marker (note, pin, signpost post, flag). */
  markerColor: ChartColor;
  /** Signpost: an emoji on the label, or `null`. */
  emoji: string | null;
};

export type TableProperties = {
  rows: number;
  columns: number;
  /** `rows` x `columns` cell texts. */
  cells: string[][];
  textStyle: DrawingTextStyle;
  cellFill: DrawingFill;
  border: { visible: boolean; color: ChartColor; width: number };
};

/** An image: a data URL kept in the drawing, or a URL from `ChartDrawingStorage.storeImage`. */
export type DrawingImageSource = { kind: "dataUrl" | "url"; value: string };

export type ImageProperties = {
  /** `null` until a file is picked. */
  source: DrawingImageSource | null;
  opacity: number;
};

export type GlyphProperties = {
  /** Emoji text, or the icon name. */
  glyph: string;
  /** Icon colour. */
  color: ChartColor;
  /** Size (px). */
  size: number;
  /** Rotation (degrees). */
  angle: number;
};

type P = ChartDrawingPoint;
export type DrawingPoints1 = [P];
export type DrawingPoints2 = [P, P];
export type DrawingPoints3 = [P, P, P];
export type DrawingPoints4 = [P, P, P, P];
export type DrawingPoints5 = [P, P, P, P, P];
export type DrawingPoints6 = [P, P, P, P, P, P];
export type DrawingPoints7 = [P, P, P, P, P, P, P];
/** Open tools (path, polyline, brush, highlighter, ghost feed): two points or more. */
export type DrawingOpenPoints = [P, P, ...P[]];

type Shape<Tool extends DrawingTool, Points, Properties> = {
  tool: Tool;
  points: Points;
  properties: Properties;
};

/** Tool, points and properties of a saved drawing: one variant per points rule and schema. */
export type DrawingShape =
  | Shape<SegmentTool, DrawingPoints2, SegmentProperties>
  | Shape<LevelLineTool, DrawingPoints1, LevelLineProperties>
  | Shape<"parallelChannel", DrawingPoints3, ParallelChannelProperties>
  | Shape<"regressionTrend", DrawingPoints2, RegressionTrendProperties>
  | Shape<ChannelTool, DrawingPoints3, ChannelProperties>
  | Shape<PitchforkTool, DrawingPoints3, PitchforkProperties>
  | Shape<FibTwoPointTool, DrawingPoints2, FibProperties>
  | Shape<FibThreePointTool, DrawingPoints3, FibProperties>
  | Shape<GannTool, DrawingPoints2, GannProperties>
  | Shape<PatternFourPointTool, DrawingPoints4, PatternProperties>
  | Shape<PatternFivePointTool, DrawingPoints5, PatternProperties>
  | Shape<PatternSevenPointTool, DrawingPoints7, PatternProperties>
  | Shape<ElliottFourPointTool, DrawingPoints4, ElliottProperties>
  | Shape<ElliottSixPointTool, DrawingPoints6, ElliottProperties>
  | Shape<CycleTool, DrawingPoints2, CycleProperties>
  /** Points: entry, profit level at the end time, stop level at the end time. */
  | Shape<PositionTool, DrawingPoints3, RiskRewardProperties>
  | Shape<"positionForecast", DrawingPoints2, PositionForecastProperties>
  | Shape<"barsPattern", DrawingPoints2, BarsPatternProperties>
  | Shape<"ghostFeed", DrawingOpenPoints, GhostFeedProperties>
  | Shape<"sector", DrawingPoints3, SectorProperties>
  | Shape<"anchoredVwap", DrawingPoints1, AnchoredVwapProperties>
  | Shape<"fixedRangeVolumeProfile", DrawingPoints2, VolumeProfileProperties>
  | Shape<"anchoredVolumeProfile", DrawingPoints1, VolumeProfileProperties>
  | Shape<RangeTool, DrawingPoints2, RangeProperties>
  | Shape<BrushTool, DrawingOpenPoints, BrushProperties>
  | Shape<"arrowMarker", DrawingPoints2, ArrowMarkProperties>
  | Shape<ArrowMarkOnePointTool, DrawingPoints1, ArrowMarkProperties>
  | Shape<ShapeTwoPointTool, DrawingPoints2, ShapeProperties>
  | Shape<ShapeThreePointTool, DrawingPoints3, ShapeProperties>
  | Shape<"doubleCurve", DrawingPoints4, ShapeProperties>
  | Shape<PathTool, DrawingOpenPoints, PathProperties>
  | Shape<TextBlockOnePointTool, DrawingPoints1, TextBlockProperties>
  | Shape<TextBlockTwoPointTool, DrawingPoints2, TextBlockProperties>
  | Shape<"table", DrawingPoints1, TableProperties>
  | Shape<"image", DrawingPoints2, ImageProperties>
  | Shape<GlyphTool, DrawingPoints1, GlyphProperties>;

/** The properties of one of the schemas. */
export type DrawingProperties = DrawingShape["properties"];

/** What every saved drawing has besides its tool, points and properties. */
export type DrawingBase = {
  id: string;
  pane: DrawingPane;
  /** Locked drawings cannot be moved; they can still be selected and removed. */
  locked: boolean;
  /** Hidden by its own eye (context menu Hide). */
  hidden: boolean;
  /** Visual order among the drawings (higher is drawn above). */
  zIndex: number;
  group: DrawingGroup | null;
  sync: DrawingSync;
  /** The intervals the drawing is drawn on (Visibility tab). */
  visibility: IntervalVisibility;
  /** Last change (ms since epoch). */
  updatedAt: number;
};

/**
 * A saved drawing (stored document version 2). Points are timestamps and prices, so drawings
 * keep their place on every timeframe. `properties` holds every setting of the tool.
 */
export type Drawing = DrawingBase & DrawingShape;

/** `extendData` of a saved drawing's overlay: its text content ("" for none) and properties. */
export type DrawingOverlayData<Properties extends DrawingProperties> = {
  text: string;
  properties: Properties;
};

type TemplateOf<S> = S extends {
  tool: infer Tool;
  properties: infer Properties;
}
  ? { id: string; name: string; tool: Tool; properties: Properties }
  : never;

/** A saved drawing template: named properties of one tool. */
export type ChartDrawingTemplate = TemplateOf<DrawingShape>;

/** Where the drawing templates are kept (shared by every symbol). */
export type ChartDrawingTemplateStorage = {
  /** The templates of `tool`, in saving order. */
  load(tool: DrawingTool): Promise<readonly ChartDrawingTemplate[]>;
  /** Adds the template, or replaces the one with the same id. */
  save(template: ChartDrawingTemplate): Promise<void>;
  remove(id: string): Promise<void>;
};

/** Optional parts of a drawing storage. */
export type DrawingStorageExtras = {
  /** Drawing templates; browser storage without it. */
  templates?: ChartDrawingTemplateStorage;
  /**
   * Keeps an image of the Image tool and gives its URL. Without it the image is kept in the
   * drawing as a data URL.
   */
  storeImage?(image: Blob): Promise<string>;
};

/**
 * Where saved drawings are kept, per exact symbol key (never normalized). The browser default
 * is `createBrowserDrawingStorage`.
 */
export type DrawingStorage = DrawingStorageExtras & {
  load(symbolKey: string): Promise<readonly Drawing[]>;
  /** Adds the drawing, or replaces the one with the same id. */
  upsert(symbolKey: string, drawing: Drawing): Promise<void>;
  remove(symbolKey: string, ids: readonly string[]): Promise<void>;
  /** Calls `onChange` when the drawings of `symbolKey` change elsewhere (another tab). */
  subscribe?(symbolKey: string, onChange: () => void): () => void;
};

/** A left-toolbar group whose button arms its last used item. */
export type DrawingToolGroup =
  | "cursors"
  | "trend"
  | "gann_fibonacci"
  | "patterns"
  | "forecasting"
  | "shapes"
  | "annotations"
  | "icons";

/** An item of the left toolbar fly-outs, the favourites bar and the last used item of a group. */
export type ChartDrawingToolbarItem =
  | { kind: "cursor"; cursor: ChartDrawingCursor }
  | { kind: "eraser" }
  | { kind: "tool"; tool: Exclude<DrawingTool, GlyphTool> }
  /** An emoji or icon of the Icons panel. */
  | { kind: "glyph"; tool: GlyphTool; glyph: string }
  /** The Simulation forecast (listed only while the chart has `forecast`). */
  | { kind: "forecast" }
  | { kind: "measure" }
  | { kind: "zoom" };

// ---------------------------------------------------------------------------------------------
// The drawing session and the overlays of the drawings
// ---------------------------------------------------------------------------------------------

/** Magnet of the drawing tools (`ChartSettings.klinechart.mode`). */
export type DrawingMagnet = OverlayMode;

/** A text note waiting for its text in the text dialog. */
export type TextNoteEdit =
  | {
      id: string;
      /** The saved note's text. */
      text: string;
      isNew: false;
    }
  | {
      id: string;
      /** Empty: a new note has no text yet. */
      text: string;
      /** A note just drawn: cancelling the dialog removes it. */
      isNew: true;
      /**
       * The new note as it is saved, not stored yet: its point, pane and default style, no
       * text. The Settings dialog edits it on its tabs before Ok.
       */
      draft: Drawing;
    };

/** What an overlay callback of a drawing reads. */
export type DrawingOverlayEvent = {
  overlay: Pick<Overlay, "id" | "points" | "currentStep">;
  preventDefault?: () => void;
};

type DrawingOverlayCallback = (event: DrawingOverlayEvent) => void;

/** The overlay callbacks a drawing uses. */
export type DrawingOverlayCallbacks = {
  onDrawEnd?: DrawingOverlayCallback;
  onPressedMoveEnd?: DrawingOverlayCallback;
  onRightClick?: DrawingOverlayCallback;
  onSelected?: DrawingOverlayCallback;
  onDeselected?: DrawingOverlayCallback;
  onDoubleClick?: DrawingOverlayCallback;
  onRemoved?: DrawingOverlayCallback;
};

/** `createOverlay` options of a drawing (a narrower `OverlayCreate`). */
export type DrawingOverlayCreate = Omit<
  OverlayCreate,
  keyof DrawingOverlayCallbacks
> &
  DrawingOverlayCallbacks;

/** The chart API the drawings use; a klinecharts `Chart` fits it. */
export type DrawingChart = {
  readonly id: string;
  getOverlays(
    filter?: OverlayFilter
  ): ReadonlyArray<Pick<Overlay, "id" | "currentStep">>;
  createOverlay(
    value: DrawingOverlayCreate
  ): Nullable<string> | Array<Nullable<string>>;
  overrideOverlay(override: Partial<DrawingOverlayCreate>): boolean;
  removeOverlay(filter?: OverlayFilter): boolean;
  getDataList(): readonly KLineData[];
  subscribeAction(type: ActionType, callback: ActionCallback): void;
  unsubscribeAction(type: ActionType, callback?: ActionCallback): void;
};
