// The agent command surface of a chart: what an assistant reads and does on a mounted chart,
// through the same code paths a person's clicks take (the drawing session, the indicator
// operations, the settings writes, the Quick search rows, the replay, the undo history).
// Results come back as values; messages for the user keep going to `onNotice`,
// `onDrawingStorageError` and `onScreenshot`, and the chart shows no pop-up of its own.

import type { IndicatorCatalogEntry } from "../components/IndicatorsDialog";
import type { CompareChange } from "../compare/compareModes";
import type { DrawingOrder } from "../drawings/drawingController";
import type { DrawingSyncChoice } from "../drawings/drawingSync";
import type {
  DrawingField,
  DrawingFieldPath,
} from "../drawings/settings/fieldTypes";
import type {
  Drawing,
  DrawingMagnet,
  DrawingPane,
  DrawingStroke,
  DrawingTool,
  DrawingToolGroup,
} from "../drawings/types";
import type {
  IndicatorPaneMove,
  IndicatorVisualOrder,
} from "../indicators/indicatorOperations";
import type { ReplaySyncMode } from "../replay/replaySync";
import type { ReplaySpeed } from "../replay/replayState";
import type {
  ChartCompareMode,
  ChartIndicatorPin,
  ChartPriceScale,
  ChartType,
  IntervalVisibility,
} from "../types/client/chart";
import type { ResolvedChartFeatures } from "../types/client/features";
import type { JsonObject, JsonValue } from "../types/client/json";

/**
 * Why a command did nothing:
 * - `drawings_off`: the chart has no saved drawings (`features.drawings` off);
 * - `empty_content`: a drawing lacks the content its tool needs (a text note's text);
 * - `invalid_points`: a point count the tool does not take, or a time or price that is not a
 *   finite number (also a Go to or replay time, and a range that ends before it starts);
 * - `unknown_field`: a field the tool or the settings do not have, or a value they refuse;
 * - `unknown_indicator`: an indicator the catalog or the chart does not have;
 * - `unknown_command`: a Quick search row the chart does not list now;
 * - `not_available`: the chart offers it nowhere now (no such control, a disabled row, a limit
 *   a person meets too);
 * - `unknown_drawing`: a drawing id the chart does not have;
 * - `not_readable`: an indicator whose values are not numbers per bar (lists of points), or
 *   whose values the chart is still computing.
 */
export type ChartCommandError =
  | "drawings_off"
  | "empty_content"
  | "invalid_points"
  | "unknown_field"
  | "unknown_indicator"
  | "unknown_command"
  | "not_available"
  | "unknown_drawing"
  | "not_readable";

export type ChartCommandResult<T> =
  { ok: true; value: T } | { ok: false; code: ChartCommandError };

/** The value of a command that returns nothing but its success. */
export type ChartCommandDone = Record<string, never>;

/** The chart tools of the surface (`KLineChart` `features`, resolved). */
export type ChartAgentFeatures = Readonly<ResolvedChartFeatures>;

/** A point as the assistant gives it: an ISO-8601 time and a price (or pane value). */
export type AgentDrawingPoint = { time: string; price: number };

/** A value for a field of the tool's Settings dialog (`toolFields`), at its path. */
export type AgentFieldValue = { path: DrawingFieldPath; value: JsonValue };

/**
 * A drawing to add, as the Plus menu adds one: the tool, its points (snapped to the open
 * time of their bar), the fields of its Settings dialog, its text (the Text tab's text) and its
 * pane (the price pane without one). It syncs as the chart's new drawings do.
 */
export type AgentDrawingInput = {
  tool: DrawingTool;
  points: readonly AgentDrawingPoint[];
  fields?: readonly AgentFieldValue[];
  text?: string;
  pane?: DrawingPane;
};

/** A change of a drawing, as its Settings dialog makes it: the id stays. */
export type AgentDrawingEdit = {
  id: string;
  points?: readonly AgentDrawingPoint[];
  fields?: readonly AgentFieldValue[];
  text?: string;
};

/** The arrangement menus of drawings: lock, hide, visual order, sync, intervals, clone. */
export type AgentDrawingArrange =
  | { kind: "lock"; ids: readonly string[]; locked: boolean }
  | { kind: "hide"; ids: readonly string[]; hidden: boolean }
  | { kind: "order"; ids: readonly string[]; order: DrawingOrder }
  | { kind: "sync"; ids: readonly string[]; sync: DrawingSyncChoice }
  | {
      kind: "intervals";
      ids: readonly string[];
      visibility: IntervalVisibility;
    }
  /** The copies go on top of the drawings; `state()` lists them once the chart updates. */
  | { kind: "clone"; ids: readonly string[] };

/**
 * The indicator actions: add one from the Indicators dialog's catalog (with its saved
 * defaults), and the legend's and its Settings dialog's actions on a stored indicator.
 */
export type AgentIndicatorOp =
  | { kind: "create"; name: string }
  | { kind: "remove"; id: string }
  | { kind: "hide"; id: string; hidden: boolean }
  /** The Inputs tab's Ok: the indicator's calc params. */
  | { kind: "inputs"; id: string; calcParams: readonly number[] }
  | { kind: "move"; id: string; move: IndicatorPaneMove }
  | { kind: "pin"; id: string; pin: ChartIndicatorPin }
  | { kind: "order"; id: string; order: IndicatorVisualOrder };

/** A change of the compare list (the Compare dialog and the compare legend rows). */
export type AgentCompareChange = Exclude<CompareChange, { kind: "restore" }>;

/**
 * The chart's settings:
 * - `timeframe`: the interval menu (seconds), also an interval it adds ("Search or add");
 * - `chart_type`: the chart type menu;
 * - `magnet`: the Magnets button and its Weak and Strong choices;
 * - `dialog`: the Settings dialog's Ok with `patch` over its values (the Symbol, Status line,
 *   Scales and lines, Canvas and Alerts tabs: `chartStyles`, `priceScale`, `scale`,
 *   `timeScale`, `statusLine`, `symbol`, `canvas`, `alerts`, `display.priceAlerts`);
 * - `template`: the Settings dialog's template `name` (`null`: Apply defaults) and Ok;
 * - `save_template`: the dialog's "Save as…" of the chart's look under `name`;
 * - `compare`: a change of the compare list.
 */
export type AgentChartSettingsOp =
  | { kind: "timeframe"; seconds: number }
  | { kind: "chart_type"; chartType: ChartType }
  | { kind: "magnet"; magnet: DrawingMagnet }
  | { kind: "dialog"; patch: JsonObject }
  | { kind: "template"; name: string | null }
  | { kind: "save_template"; name: string }
  | { kind: "compare"; change: AgentCompareChange };

/** The bar replay panel's and start menu's actions. */
export type AgentReplayOp =
  | { kind: "select_date"; time: string }
  | { kind: "first_day" }
  | { kind: "random_bar" }
  | { kind: "continue" }
  | { kind: "step" }
  | { kind: "play" }
  | { kind: "pause" }
  | { kind: "speed"; speed: ReplaySpeed }
  /** Step by bars of `seconds`; `null`: "Same as chart". */
  | { kind: "update_interval"; seconds: number | null }
  /** "Replay on ▸ Current chart / All charts" of a chart in a layout. */
  | { kind: "sync"; mode: ReplaySyncMode }
  | { kind: "realtime" }
  | { kind: "exit" };

/** The navigation: Go to (a date or a range), zoom, scroll, Reset chart view, the newest bar. */
export type AgentViewOp =
  | { kind: "go_to"; time: string }
  | { kind: "range"; from: string; to: string }
  | { kind: "zoom"; direction: "in" | "out" }
  /** Moves the view `bars` bars back in time (a negative count moves it forward). */
  | { kind: "scroll"; bars: number }
  | { kind: "reset" }
  | { kind: "newest" };

/** A drawing on the chart, as the state lists it. */
export type ChartAgentDrawing = {
  id: string;
  tool: DrawingTool;
  /** The tool's name ("Trendline"). */
  label: string;
  pane: DrawingPane;
  hidden: boolean;
  locked: boolean;
  selected: boolean;
};

/** A stored indicator of the chart. */
export type ChartAgentIndicator = {
  id: string;
  /** Template name (`create`'s `name`). */
  name: string;
  /** Its name in the Indicators dialog, else the template name. */
  label: string;
  /** Its stored calc params; `null`: the template's. */
  calcParams: readonly number[] | null;
  /** Its pane: `candle` (the price pane) or the id of its own pane. */
  pane: string;
  hidden: boolean;
};

/** A figure of an indicator: the key of its values in the rows, and its legend title. */
export type ChartAgentIndicatorFigure = {
  key: string;
  /** The title without its trailing ":" ("Atr: " is "Atr"); `null`: an untitled figure. */
  title: string | null;
};

/** The numbers an indicator computed at a bar. */
export type ChartAgentIndicatorRow = {
  /** The bar's open time, ISO-8601. */
  time: string;
  /** The numbers by figure key; a figure without a number at this bar is left out. */
  values: Readonly<Record<string, number>>;
};

/** The values a stored indicator computed on the chart's bars, as `indicatorValues` reads them. */
export type ChartAgentIndicatorValues = {
  indicator: ChartAgentIndicator;
  /** The inputs the values were computed with; `null` when they are not all numbers. */
  calcParams: readonly number[] | null;
  /**
   * The figures read, in the indicator's order. An indicator without figures (one that marks
   * points) has a figure for each row field that holds numbers, untitled.
   */
  figures: readonly ChartAgentIndicatorFigure[];
  /** A row for each real bar with at least one number, oldest first. */
  rows: readonly ChartAgentIndicatorRow[];
};

/** A compare symbol of the chart. */
export type ChartAgentCompare = {
  symbolKey: string;
  mode: ChartCompareMode;
  visible: boolean;
};

/** A drawing's points and look, as the assistant checks what is drawn. */
export type ChartAgentDrawingDetail = {
  id: string;
  tool: DrawingTool;
  points: readonly AgentDrawingPoint[];
  /** Its text (the Text tab's, a channel's label, a range's custom text); `null` without one. */
  text: string | null;
  /** Its line (`stroke`); `null` for a tool drawn without one line (levels, text blocks, glyphs). */
  stroke: DrawingStroke | null;
  /** A Fibonacci tool's "Fib levels based on log scale"; `null` for the other tools. */
  fibLog: boolean | null;
};

/** A bar that has closed: its open time (ISO-8601) and prices. */
export type ChartAgentClosedBar = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

/** What the chart shows now, compact: ids and names, never pixels. */
export type ChartAgentState = {
  chartId: string;
  symbolKey: string;
  /** The interval (seconds). */
  timeframe: number;
  chartType: ChartType;
  /** The price pane's scale: Regular (`linear`), Logarithmic, Percent or Indexed to 100. */
  priceScale: ChartPriceScale;
  /**
   * The newest real bar whose open plus one interval is not after now; `null` without one. A
   * forecast candle is never closed.
   */
  lastClosed: ChartAgentClosedBar | null;
  magnet: DrawingMagnet;
  drawingsVisible: boolean;
  /** The drawings on this chart, top of the visual order first. */
  drawingSummaries: readonly ChartAgentDrawing[];
  indicators: readonly ChartAgentIndicator[];
  compare: readonly ChartAgentCompare[];
  /** The first and last bar in view (ISO-8601); `null` without bars. */
  visibleRange: { from: string; to: string } | null;
  /** The bar replay: `null` on a chart without it. */
  replay: "off" | "picking" | "active" | null;
  /** What Undo and Redo would do now; `null`: nothing. */
  undo: string | null;
  redo: string | null;
};

/** The bars to read: from and to (ISO-8601, inclusive); `null` is open-ended, a bound that is not a date matches no bar. */
export type ChartBarRange = { from: string | null; to: string | null };

/** A bar of the chart's data. */
export type ChartAgentBar = {
  /** Open time, ISO-8601. */
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  /** A candle the Simulation's forecast made, after its origin; `false` for a real bar. */
  forecast: boolean;
};

/**
 * A control of the chart an assistant points at: the forecast bar's Forecast button, its
 * Volatility, Swings and Swing size fields and its Clear button, and the left toolbar's group
 * buttons.
 */
export type ChartControlId =
  | "forecast.button"
  | "forecast.volatility"
  | "forecast.swings"
  | "forecast.swing_size"
  | "forecast.clear"
  | `toolbar.${DrawingToolGroup}`;

/**
 * What `locate` finds on the chart: a point (time and price) of the price pane, a drawing, or
 * a control.
 */
export type ChartLocateTarget =
  | { kind: "point"; time: string; price: number }
  | { kind: "drawing"; id: string }
  | { kind: "control"; id: ChartControlId };

/** The tab of a tool's Settings dialog a field is on. */
export type DrawingFieldTab = "inputs" | "style" | "text";

/** A field of a tool's Settings dialog, as `draw` and `edit` take it in `fields`. */
export type DrawingFieldInfo = {
  tab: DrawingFieldTab;
  /** Where its value is; a path under it sets a part (`["stroke", "color"]` under `["stroke"]`). */
  path: DrawingFieldPath;
  label: string;
  kind: DrawingField["kind"];
  /** The values a `choice`, `group_choice` or `tool` field takes. */
  options?: readonly (string | number)[];
  min?: number;
  max?: number;
  /** A `point_price` field: the point it moves (0 is the first). */
  point?: number;
};

/** An indicator the Indicators dialog lists. */
export type ChartIndicatorCatalogEntry = IndicatorCatalogEntry;

/** A Quick search row: `runCommand(id)` runs it as choosing it does. */
export type ChartCommandInfo = {
  id: string;
  label: string;
  group: string;
  /** A check box's, radio row's or toggle's state; `null` for an action. */
  check: boolean | null;
  disabled: boolean;
};

/** The snapshot menu's rows. */
export type ChartScreenshotAction = "download" | "copy" | "open";

/** One mounted chart's commands (`chartCommandRegistry`). */
export type ChartCommandSurface = {
  /** The chart's settings name (`chartSettingName`). */
  readonly chartId: string;
  /** The exact symbol key of the chart. */
  readonly symbolKey: string;
  readonly layoutId: string | null;
  readonly features: ChartAgentFeatures;
  state(): ChartAgentState;
  /** The stored drawing `id` with every property; `null` when the chart has none. */
  drawing(id: string): Drawing | null;
  /**
   * The points and look of the stored drawings `ids`, in their order and each once; an id the
   * chart has no drawing of is left out.
   */
  drawingDetails(ids: readonly string[]): readonly ChartAgentDrawingDetail[];
  /** The bars in the range, oldest first; a Simulation's forecast candles come marked. */
  bars(range: ChartBarRange | null): readonly ChartAgentBar[];
  /**
   * The values the stored indicator `id` computed on the chart's bars in the range, oldest
   * first, with the inputs the chart computed them with; the Simulation's forecast candles are
   * left out. `figures` picks figure keys (`unknown_field` for a key the indicator does not
   * have); `null` or none: every figure.
   */
  indicatorValues(
    id: string,
    range: ChartBarRange | null,
    figures: readonly string[] | null
  ): ChartCommandResult<ChartAgentIndicatorValues>;
  /**
   * Where the target is on the screen now (viewport CSS px): a point's pixel or the box of a
   * drawing's points, cut to its pane's drawing area, or a control's box. A line through one
   * point (horizontal line or ray, vertical line, crossline) is its point moved along a line it
   * draws into the pane: a horizontal ray whose point is left of the view is at the pane's left
   * edge. `null` while it is not shown: outside its pane's drawing area, a hidden drawing or
   * one not drawn on this chart, a control that is not mounted or not laid out.
   */
  locate(target: ChartLocateTarget): DOMRect | null;
  /**
   * Moves the view so a point or a drawing shows, as Go to a range does: the older bars it
   * needs load first, then the time from its first to its last point fits across the price
   * pane, past the last bar for a time after it; a view that shows its times already keeps
   * them (a horizontal ray whose point is left of the view, a horizontal line). The price axis
   * then shows its prices too, above or below the bars in view, while Auto keeps fitting the
   * bars; prices it shows already leave the axis as it is. They stay in the fit until the time
   * scale next scrolls or zooms (a pan, a wheel, a key, a button, Go to, `chart_view`), the
   * price axis' Auto changes or fits again, or `endBringIntoView`, then the axis fits the bars
   * alone as before. A price axis whose Auto is off keeps the range the user set, and a drawing
   * on another pane moves in time only. The stored right offset stays. It returns before the
   * view moves (bars may still be loading); `locate` tells when it shows. `not_available` for a
   * control, a point `locate` cannot place, a drawing the chart does not draw now (hidden, not
   * on this interval or chart), or while Go to is not available (a locked interval, a bar
   * replay).
   */
  bringIntoView(
    target: ChartLocateTarget
  ): ChartCommandResult<ChartCommandDone>;
  /**
   * The stop Bring into view moved to is done (a highlight or a tour ended): the prices it
   * added leave the price axis, whose Auto fits the bars in view alone again, as before. The
   * view keeps its times. A price axis that shows no such prices, or whose Auto is off, is left
   * as it is.
   */
  endBringIntoView(): void;
  /** The fields of the tool's Settings dialog (Inputs, Style, Text). */
  toolFields(tool: DrawingTool): readonly DrawingFieldInfo[];
  /** The Indicators dialog's catalog. */
  indicatorCatalog(): readonly ChartIndicatorCatalogEntry[];
  /** Quick search's rows; none without the chart's top toolbar. */
  commands(): readonly ChartCommandInfo[];
  /** Adds drawings in one "create" undo entry; the new ids in the input's order. */
  draw(
    input: readonly AgentDrawingInput[]
  ): ChartCommandResult<{ ids: readonly string[] }>;
  /** Saves edited drawings in one undo entry. */
  edit(
    input: readonly AgentDrawingEdit[]
  ): ChartCommandResult<{ ids: readonly string[] }>;
  /** Removes drawings; `"all"` is "Remove drawings" (locked ones by its own rule). */
  remove(
    ids: readonly string[] | "all"
  ): ChartCommandResult<{ removed: number }>;
  arrange(
    op: AgentDrawingArrange
  ): ChartCommandResult<{ ids: readonly string[] }>;
  indicator(op: AgentIndicatorOp): ChartCommandResult<{ id: string | null }>;
  settings(op: AgentChartSettingsOp): ChartCommandResult<ChartCommandDone>;
  runCommand(id: string): ChartCommandResult<ChartCommandDone>;
  replay(op: AgentReplayOp): ChartCommandResult<ChartCommandDone>;
  view(op: AgentViewOp): ChartCommandResult<ChartCommandDone>;
  /** Starts a snapshot; what it did goes to `onScreenshot`. */
  screenshot(
    action: ChartScreenshotAction
  ): Promise<ChartCommandResult<ChartCommandDone>>;
  /** Undoes or redoes the last change; the label of the change. */
  undo(op: "undo" | "redo"): ChartCommandResult<{ label: string | null }>;
  /** The names of the tool's saved drawing templates. */
  drawingTemplates(tool: DrawingTool): Promise<readonly string[]>;
  /**
   * Applies a saved drawing template (`name`) or the default template (`null`) to drawings of
   * its tool, in one undo entry, as the template menu does.
   */
  applyTemplate(
    ids: readonly string[],
    name: string | null
  ): Promise<ChartCommandResult<{ ids: readonly string[] }>>;
};

/** A saved drawing tool the assistant can draw, and the point counts it takes. */
export type AgentDrawingToolInfo = {
  tool: DrawingTool;
  label: string;
  minPoints: number;
  /** `null`: any count from `minPoints` up. */
  maxPoints: number | null;
};
