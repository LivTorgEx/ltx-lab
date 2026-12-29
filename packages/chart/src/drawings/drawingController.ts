import type {
  ActionCallback,
  ActionType,
  BarSpace,
  Bounding,
  ConvertFilter,
  Coordinate,
  DeepPartial,
  DomPosition,
  Indicator,
  IndicatorFilter,
  KLineData,
  Nullable,
  Overlay,
  OverlayCreate,
  OverlayFigure,
  OverlayFilter,
  OverlayStyle,
  Point,
  SymbolInfo,
  VisibleRange,
} from "klinecharts";

import type { CopiedIndicator } from "../indicators/indicatorOperations";
import { overrideOverlayData } from "../overlays/overrideOverlayData";
import type {
  ChartSettingsDrawings,
  IntervalVisibility,
} from "../types/client/chart";
import type {
  DrawingStorageError,
  KLineChartNotice,
} from "../types/client/notice";
import type { UndoEntry } from "../undo/undoStack";
import { drawingStorageError } from "./browserDrawingStorage";
import { diffDrawings } from "./diffDrawings";
import type { ChartClipboard } from "./drawingClipboard";
import { pastedDrawings } from "./drawingClipboard";
import {
  drawingChangeEntry,
  drawingCommandLabel,
  type DrawingCommand,
  type DrawingHistoryTarget,
} from "./drawingHistory";
import { createDrawingId } from "./drawingId";
import {
  drawingShownOn,
  drawingSyncFor,
  type DrawingSyncChoice,
  type DrawingSyncTarget,
} from "./drawingSync";
import {
  DRAWING_MAGNET_SENSITIVITY,
  DRAWING_TOOL_DEFINITIONS,
  DRAWINGS_GROUP_ID,
  DRAWINGS_PANE_ID,
  isTextTool,
  MEASURE_GROUP_ID,
  MEASURE_OVERLAY_NAME,
} from "./drawingTools";
import {
  barIndexOf,
  constrainedPoint,
  nudgedPoints,
  shiftConstraintOf,
  shiftTimestampByBars,
  straightMove,
  timestampAtBarIndex,
  type NudgeDirection,
} from "./constraints";
import { erasedPieces, partiallyErasable } from "./eraser";
import type { SavedDrawingOverlayData } from "./figures";
import { parallelChannelStart } from "./geometry/channels";
import { fibChannelStart } from "./geometry/fibonacci";
import {
  placedPositionPoints,
  positionPlacementScale,
} from "./geometry/positionTools";
import {
  closesOnFirstVertex,
  openVertices,
  polylineVertices,
} from "./geometry/shapes";
import {
  drawingAfterHandleDrag,
  handleNameOf,
  pointIndexOfFigureKey,
  pointsAfterHandleDrag,
  type DrawingHandleName,
} from "./handles";
import {
  isOverlayInProgress,
  removeInProgressOverlay,
} from "./inProgressOverlay";
import {
  visibleOnInterval,
  type VisibilityInterval,
} from "./intervalVisibility";
import {
  effectiveMagnet,
  indicatorValuesAt,
  snapValue,
  snapsToIndicators,
} from "./magnet";
import { NO_MODIFIER_KEYS, type ModifierKeys } from "./modifierKeys";
import { drawingPaneAt, drawingPaneId, type PaneIndicator } from "./paneAnchor";
import {
  completeDrawingPoints,
  drawingAtPoints,
  drawingHasContent,
  drawingOverlayData,
  latestDrawingTime,
  newDrawing,
  newDrawingBase,
  normalizeNoteText,
  sameDrawingPoints,
} from "./serialize";
import type { TransientDrawingRegistry } from "./transientDrawings";
import type {
  ChartDrawingPoint,
  Drawing,
  DrawingGroup,
  DrawingMagnet,
  DrawingPane,
  DrawingShape,
  DrawingStorage,
  DrawingTool,
  GlyphTool,
  PositionTool,
  TextNoteEdit,
} from "./types";

// ---------------------------------------------------------------------------------------------
// Chart and overlay types
// ---------------------------------------------------------------------------------------------

/**
 * The armed chart tool. One at a time per chart: arming removes the overlay in progress.
 * - `drawing`: a saved drawing tool; `glyph`: an emoji or icon of the Icons panel.
 * - `measure`, `zoom`: the measure and zoom tools (never saved).
 * - `forecast`: the Simulation forecast path; its owner creates the overlay itself.
 * - `eraser`: a click on a drawing removes it; Ctrl+click partly erases a stroke.
 */
export type DrawingArm =
  | { kind: "drawing"; tool: Exclude<DrawingTool, GlyphTool> }
  | { kind: "glyph"; tool: GlyphTool; glyph: string }
  | { kind: "measure" }
  | { kind: "forecast" }
  | { kind: "eraser" }
  | { kind: "zoom" };

/** Overlay group of the zoom tool's time range (never saved). */
export const ZOOM_GROUP_ID = "ltx-zoom";
/** Template of the zoom tool's time range of two clicks. */
export const ZOOM_OVERLAY_NAME = "ltxZoomSelection";
/**
 * Template of the zoom tool's first press, in the library's continuous drawing mode: it takes
 * the press, so a drag draws the range instead of scrolling the chart. A click goes on to the
 * range of two clicks (`ZOOM_OVERLAY_NAME`).
 */
export const ZOOM_PRESS_OVERLAY_NAME = "ltxZoomSelectionPress";

/** Pointer distance (px) of a partial erase: the weak magnet's distance. */
const ERASER_RADIUS = DRAWING_MAGNET_SENSITIVITY;

/**
 * Pointer travel (px, Manhattan) under which a press and release is a click, the library's
 * click distance (klinecharts `ManhattanDistance.CancelClick`).
 */
const CLICK_DISTANCE = 5;

/** What a drawing overlay callback reads (a klinecharts `OverlayEvent` fits it). */
export type DrawingControllerEvent = {
  overlay: Pick<Overlay, "id" | "paneId" | "points" | "currentStep">;
  /** The figure under the pointer: a point handle, a derived handle or the body. */
  figure?: Pick<OverlayFigure, "key">;
  /** Pointer position on the overlay's pane (px). */
  x?: number;
  y?: number;
  preventDefault?: () => void;
};

type DrawingControllerCallback = (event: DrawingControllerEvent) => void;

/** The overlay callbacks of a drawing (and of a transient drawing, `transientCallbacks`). */
export type DrawingControllerCallbacks = {
  onDrawing?: DrawingControllerCallback;
  onDrawEnd?: DrawingControllerCallback;
  onRemoved?: DrawingControllerCallback;
  onClick?: DrawingControllerCallback;
  onDoubleClick?: DrawingControllerCallback;
  onRightClick?: DrawingControllerCallback;
  onPressedMoveStart?: DrawingControllerCallback;
  onPressedMoving?: DrawingControllerCallback;
  onPressedMoveEnd?: DrawingControllerCallback;
  onMouseEnter?: DrawingControllerCallback;
  onMouseMove?: DrawingControllerCallback;
  onMouseLeave?: DrawingControllerCallback;
  onSelected?: DrawingControllerCallback;
  onDeselected?: DrawingControllerCallback;
};

/** `createOverlay` options of a drawing (a narrower klinecharts `OverlayCreate`). */
export type DrawingControllerOverlay = Omit<
  OverlayCreate,
  keyof DrawingControllerCallbacks
> &
  DrawingControllerCallbacks;

/** What the controller reads of an indicator on the chart. */
export type DrawingControllerIndicator = Pick<
  Indicator,
  "id" | "paneId" | "result" | "figures"
>;

/**
 * The figures klinecharts draws itself for an overlay whose template turns them on: the point
 * handles while the overlay is hovered or clicked, and the price and time labels with their
 * bands on the axes while it is the clicked overlay (klinecharts
 * `OverlayView.drawDefaultFigures`, `OverlayYAxisView.getDefaultFigures`,
 * `OverlayXAxisView.getDefaultFigures`).
 */
export type DrawingDefaultFigures = Pick<
  Overlay,
  "needDefaultPointFigure" | "needDefaultXAxisFigure" | "needDefaultYAxisFigure"
>;

/** The chart API the drawing controller uses; a klinecharts `Chart` fits it. */
export type DrawingControllerChart = {
  readonly id: string;
  getOverlays(
    filter?: OverlayFilter
  ): ReadonlyArray<Pick<Overlay, "id" | "currentStep"> & DrawingDefaultFigures>;
  createOverlay(
    value: DrawingControllerOverlay
  ): Nullable<string> | Array<Nullable<string>>;
  overrideOverlay(override: Partial<DrawingControllerOverlay>): boolean;
  removeOverlay(filter?: OverlayFilter): boolean;
  getDataList(): readonly KLineData[];
  subscribeAction(type: ActionType, callback: ActionCallback): void;
  unsubscribeAction(type: ActionType, callback?: ActionCallback): void;
  getIndicators(
    filter?: IndicatorFilter
  ): readonly DrawingControllerIndicator[];
  convertToPixel(
    points: Array<Partial<Point>>,
    filter?: ConvertFilter
  ): Partial<Coordinate> | Array<Partial<Coordinate>>;
  convertFromPixel(
    coordinates: Array<Partial<Coordinate>>,
    filter?: ConvertFilter
  ): Partial<Point> | Array<Partial<Point>>;
  getSymbol(): Nullable<Pick<SymbolInfo, "pricePrecision">>;
  getBarSpace(): Pick<BarSpace, "bar">;
  setBarSpace(space: number): void;
  getVisibleRange(): Pick<VisibleRange, "from" | "to">;
  scrollToTimestamp(timestamp: number): void;
  getSize(
    paneId?: string,
    position?: DomPosition
  ): Nullable<Pick<Bounding, "width" | "height">>;
};

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------

/** The selected drawings (the last one is the primary), or the selected transient drawing. */
export type DrawingSelection =
  | { kind: "stored"; ids: readonly string[] }
  | { kind: "transient"; id: string };

/** The primary selected drawing (the floating toolbar's drawing). */
export type SelectedDrawingView = {
  id: string;
  tool: DrawingTool;
  locked: boolean;
};

/**
 * A drawing the chart adds without the user drawing it (`addDrawings`): its tool, points and
 * properties, and its pane (the candle pane without one).
 */
export type NewDrawing = DrawingShape & { pane?: DrawingPane };

/** A drawing on this chart, as the session lists it. */
export type DrawingSummary = {
  id: string;
  tool: DrawingTool;
  /** TradingView's name of the tool. */
  label: string;
  pane: DrawingPane;
  hidden: boolean;
  locked: boolean;
  zIndex: number;
  group: DrawingGroup | null;
  selected: boolean;
};

/** The Settings dialog tab a request opens; `null` is the dialog's first tab. */
export type DrawingSettingsTab = "inputs" | "style" | "text" | "visibility";

/** The drawings the Settings dialog is asked to show (double-click, Settings…). */
export type DrawingSettingsRequest =
  | { kind: "stored"; ids: readonly string[]; tab: DrawingSettingsTab | null }
  | { kind: "transient"; id: string };

/** The cell of a table drawing being edited (Tab / Shift+Tab move it). */
export type TableCell = { id: string; row: number; column: number };

/** The drawing under the pointer (wheel click removes it). */
export type HoveredDrawing = { kind: "stored" | "transient"; id: string };

/** Visual order ▸ of the context menu. */
export type DrawingOrder = "front" | "forward" | "backward" | "back";

/** A pointer press on the chart, before klinecharts handles it. */
export type DrawingPointerDown = {
  /** `PointerEvent.button`: 0 main, 1 wheel. */
  button: number;
  shift: boolean;
  mod: boolean;
  /** Where (px, any fixed origin such as the viewport's): a click is a press and release here. */
  x: number;
  y: number;
};

/** The release of a pointer press on the chart, before klinecharts handles it. */
export type DrawingPointerUp = Pick<DrawingPointerDown, "button" | "x" | "y">;

/** The chart's interval for the drawings: the Visibility tab interval and one bar (ms). */
export type DrawingTimeframe = { interval: VisibilityInterval; barMs: number };

/** What the drawing UI shows. */
export type DrawingControllerState = {
  armed: DrawingArm | null;
  selection: DrawingSelection | null;
  /** The primary selected drawing; `null` when none or a transient drawing is selected. */
  selected: SelectedDrawingView | null;
  /** Saved drawings drawn on the chart (hidden ones too). */
  drawingCount: number;
  /** The drawings "Remove drawings" removes (locked ones only with "Always remove locked"). */
  removableCount: number;
  /** The drawings on this chart, top of the visual order first. */
  summaries: readonly DrawingSummary[];
  /** The text note in the text dialog. */
  textEdit: TextNoteEdit | null;
  settingsRequest: DrawingSettingsRequest | null;
  tableCell: TableCell | null;
  /** The zoom tool zoomed in: "Zoom out" restores the view before. */
  zoomed: boolean;
  /** A finished measure is on the chart; a further click or Esc (`disarm`) removes it. */
  measureShown: boolean;
};

export const IDLE_DRAWING_STATE: DrawingControllerState = {
  armed: null,
  selection: null,
  selected: null,
  drawingCount: 0,
  removableCount: 0,
  summaries: [],
  textEdit: null,
  settingsRequest: null,
  tableCell: null,
  zoomed: false,
  measureShown: false,
};

// ---------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------

/** A choice of the Hide options menu. */
export type DrawingHideOption = ChartSettingsDrawings["hideOption"];

/**
 * The settings after the Hide options button or a menu row: the option is chosen and toggled.
 * Hide all hides drawings, indicators, positions and orders, or shows them when all three are
 * hidden.
 */
export function hideOptionPatch(
  current: ChartSettingsDrawings,
  option: DrawingHideOption
): Partial<ChartSettingsDrawings> {
  switch (option) {
    case "drawings":
      return { hideOption: option, visible: !current.visible };
    case "indicators":
      return {
        hideOption: option,
        indicatorsVisible: !current.indicatorsVisible,
      };
    case "trading":
      return { hideOption: option, tradingVisible: !current.tradingVisible };
    case "all": {
      const show =
        !current.visible &&
        !current.indicatorsVisible &&
        !current.tradingVisible;
      return {
        hideOption: option,
        visible: show,
        indicatorsVisible: show,
        tradingVisible: show,
      };
    }
  }
}

/** A choice of the Lock options menu. */
export type DrawingLockOption = ChartSettingsDrawings["lockOption"];

/**
 * The settings after the Lock options button or a menu row: the option is chosen and toggled.
 * Lock all locks drawings and indicators, or unlocks both when both are locked.
 */
export function lockOptionPatch(
  current: ChartSettingsDrawings,
  option: DrawingLockOption
): Partial<ChartSettingsDrawings> {
  switch (option) {
    case "drawings":
      return { lockOption: option, lockDrawings: !current.lockDrawings };
    case "indicators":
      return { lockOption: option, lockIndicators: !current.lockIndicators };
    case "all": {
      const unlock = current.lockDrawings && current.lockIndicators;
      return {
        lockOption: option,
        lockDrawings: !unlock,
        lockIndicators: !unlock,
      };
    }
  }
}

/** What a Remove objects row removes. */
export type RemoveObjectsKind = "drawings" | "indicators" | "all";

function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** Notice of a paste with an empty chart clipboard. */
export const NOTHING_TO_PASTE = "Nothing to paste";

/** The Remove objects row and its undo label: "Remove 3 drawings & 1 indicator". */
export function removeObjectsLabel(
  kind: RemoveObjectsKind,
  drawings: number,
  indicators: number
): string {
  switch (kind) {
    case "drawings":
      return `Remove ${counted(drawings, "drawing")}`;
    case "indicators":
      return `Remove ${counted(indicators, "indicator")}`;
    case "all":
      return `Remove ${counted(drawings, "drawing")} & ${counted(indicators, "indicator")}`;
  }
}

/**
 * The cell after Tab (or Shift+Tab, `backwards`) in a `rows` x `columns` table: along the row,
 * then to the next row, wrapping at the ends.
 */
export function nextTableCell(
  rows: number,
  columns: number,
  cell: Pick<TableCell, "row" | "column">,
  backwards: boolean
): Pick<TableCell, "row" | "column"> {
  const count = Math.max(1, rows) * Math.max(1, columns);
  const width = Math.max(1, columns);
  const index = cell.row * width + cell.column;
  const next = (((index + (backwards ? -1 : 1)) % count) + count) % count;
  return { row: Math.floor(next / width), column: next % width };
}

function errorOf(reason: Error | string | null | undefined): Error | null {
  return reason instanceof Error ? reason : null;
}

// ---------------------------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------------------------

export type DrawingControllerOptions = {
  chart: DrawingControllerChart;
  /** Exact symbol key whose drawings are shown. */
  symbolKey: string;
  storage: DrawingStorage;
  /**
   * Saved drawings are restored and drawing tools arm. Without them only measure, zoom and the
   * forecast tool arm.
   */
  drawingsEnabled: boolean;
  /** This chart and its multi-chart layout: which drawings it shows (their sync). */
  target: DrawingSyncTarget;
  /** `ChartSettings.drawings` of the chart. */
  settings: ChartSettingsDrawings;
  /** The magnet in effect (`ChartSettings.klinechart.mode`). */
  magnet: DrawingMagnet;
  /** The chart's interval; `null` draws drawings on every interval. */
  timeframe: DrawingTimeframe | null;
  /** Market replay cursor (ms): drawings with a point after it are hidden. */
  hideAfter: number | null;
  /** Per-overlay styles of a saved drawing, or of a new drawing of a tool while it is drawn. */
  styles: (source: Drawing | DrawingTool) => DeepPartial<OverlayStyle>;
  /** Whether a klinecharts overlay template is registered; tools without one are not drawn. */
  isOverlayRegistered?: (name: string) => boolean;
  /** Shift / Alt / Ctrl held (klinecharts events carry no modifier keys). */
  modifiers?: Pick<ModifierKeys, "get">;
  /** The chart's transient drawings (the Simulation forecast path). */
  transients?: TransientDrawingRegistry;
  clipboard?: ChartClipboard;
  /** Records a change on the chart's undo history. */
  push?: (entry: UndoEntry) => void;
  /** Paste of a copied indicator; returns whether it was added. */
  onPasteIndicator?: (indicator: CopiedIndicator) => boolean;
  /** The symbol's price tick (arrow keys); `null` uses the chart's price precision. */
  tickSize?: () => number | null;
  /**
   * Completes a placed drawing before it is saved, as part of its creation (one undo entry):
   * the same id and tool back, with what it takes from the chart (a bars pattern's snapshot of
   * its source bars). Without it a drawing is saved as placed.
   */
  completeDrawing?: (drawing: Drawing) => Drawing;
  /**
   * The Settings tab a placed drawing of `tool` opens on, `null` for none: where its field
   * table asks for its content (`placedDrawingSettingsTab`). Without it a placed
   * text tool opens on its Text tab. The Text tool is not saved before it has text: its text
   * edit (`textEdit.draft`) opens the Settings dialog on its Text tab instead.
   */
  placedSettingsTab?: (tool: DrawingTool) => DrawingSettingsTab | null;
  onChange: (state: DrawingControllerState) => void;
  /** A change reached the storage; other charts of the symbol reload. */
  onSaved: () => void;
  /** A storage read or write failed; the drawings on the chart stay. */
  onStorageError?: (error: DrawingStorageError) => void;
  /** A message for the app's toasts (`KLineChart` `onNotice`): "Nothing to paste". */
  onNotice?: (notice: KLineChartNotice) => void;
  now?: () => number;
  createId?: () => string;
};

/**
 * Drawings of one chart and one symbol: restore, the armed tool, selection, moves, the
 * eraser, copy and paste, undo entries and persistence. Overlay callbacks read only the
 * overlay id, pane, points and figure; everything else comes from the stored drawings. Nothing
 * is saved from `onRemoved`.
 */
export type DrawingController = {
  getState(): DrawingControllerState;
  /** Removes the overlay in progress (any tool) and a finished measure, then arms `arm`. */
  armTool(arm: DrawingArm): void;
  /**
   * Removes the overlay in progress (any tool) and a finished measure, and clears the armed
   * tool (Esc).
   */
  disarm(): void;
  deselect(): void;
  /** Selects the drawings `ids` of this chart (paste, added drawings). */
  select(ids: readonly string[]): void;
  /** Selects the transient drawing `id`. */
  selectTransient(id: string): void;
  /** The overlay callbacks a transient drawing's owner adds to its overlay. */
  transientCallbacks(id: string): DrawingControllerCallbacks;
  /** The drawing under the pointer. */
  getHovered(): HoveredDrawing | null;
  /** The stored drawing `id`, or `null`. */
  drawing(id: string): Drawing | null;
  setLocked(ids: readonly string[], locked: boolean): void;
  setHidden(ids: readonly string[], hidden: boolean): void;
  setGroup(ids: readonly string[], group: DrawingGroup | null): void;
  reorder(ids: readonly string[], order: DrawingOrder): void;
  setSync(ids: readonly string[], choice: DrawingSyncChoice): void;
  setIntervalVisibility(
    ids: readonly string[],
    visibility: IntervalVisibility
  ): void;
  /**
   * Saves edited drawings (same ids) in one undo entry (settings dialog Ok, toolbar). A
   * drawing may come back as another tool (the pitchforks' Style): its overlay is made again
   * with that tool's template.
   */
  replaceDrawings(command: DrawingCommand, drawings: readonly Drawing[]): void;
  /** Draws edited drawings without saving them (dialog preview); `null` draws the stored ones. */
  previewDrawings(drawings: readonly Drawing[] | null): void;
  /** Copies of `ids` at the same place, on top and selected. */
  cloneDrawings(ids: readonly string[]): void;
  /**
   * Adds drawings the user did not draw (the Plus menu's "Draw horizontal line") in one
   * "create" undo entry, on top and selected. Each gets a new id and the sync of new
   * drawings; a drawing storage would drop (a text note without text) is left out. Returns
   * the new ids; none while saved drawings are off.
   */
  addDrawings(drawings: readonly NewDrawing[]): readonly string[];
  removeDrawings(ids: readonly string[]): void;
  /** "Remove drawings": every drawing on this chart, locked ones with "Always remove locked". */
  removeAllDrawings(): void;
  /** Delete / Backspace: the selection (a transient drawing through its `onRemove`). */
  removeSelection(): boolean;
  /** Ctrl+C: copies the selected drawings; a transient drawing copies nothing. */
  copySelection(): boolean;
  /** Ctrl+V: pastes the copied drawings or indicator. */
  paste(): boolean;
  /** Arrow keys: moves the selected drawings one bar or one price tick. */
  nudge(direction: NudgeDirection): boolean;
  /** A press on the chart: wheel click removes, Shift+click arms measure. */
  pointerDown(press: DrawingPointerDown): boolean;
  /**
   * The release of a press on the chart. A click (no travel) removes a finished measure, and
   * a click off the drawings clears the selection (also one `select` made, which the library
   * does not know).
   */
  pointerUp(release: DrawingPointerUp): boolean;
  /** Opens the text dialog for a text note. */
  editText(id: string): void;
  saveText(text: string): void;
  cancelText(): void;
  /** Settings… of the selection (or of `ids`). */
  requestSettings(
    ids?: readonly string[],
    tab?: DrawingSettingsTab | null
  ): void;
  closeSettings(): void;
  setTableCell(cell: TableCell | null): void;
  /** Tab / Shift+Tab in a table drawing. */
  moveTableCell(backwards: boolean): boolean;
  /** Restores the view before the last zoom of the zoom tool. */
  zoomOut(): boolean;
  setMagnet(mode: DrawingMagnet): void;
  setSettings(settings: ChartSettingsDrawings): void;
  setTimeframe(timeframe: DrawingTimeframe | null): void;
  setHideAfter(hideAfter: number | null): void;
  /** Draws the drawings on their panes again (indicators added, moved or removed). */
  refreshPanes(): void;
  /** Loads the drawings again (another chart or tab changed them). */
  reload(): void;
  /** Stops and removes this controller's overlays; later loads, events and undo are ignored. */
  dispose(): void;
};

/**
 * The overlay this controller is drawing. `zoomPress`: the zoom tool's first press
 * (`ZOOM_PRESS_OVERLAY_NAME`).
 */
type PendingOverlay = { id: string; arm: DrawingArm; zoomPress?: boolean };

/** A drawing's overlay: its pane and the template it was made with. */
type DrawnOverlay = { paneId: string; template: string };

/**
 * A drawing whose default figures are off (`syncEngineLook`): the ones its template turns on,
 * and the ones it shows now.
 */
type EngineLookOff = {
  template: DrawingDefaultFigures;
  shown: DrawingDefaultFigures;
};

const sameFigures = (
  left: DrawingDefaultFigures,
  right: DrawingDefaultFigures
) =>
  left.needDefaultPointFigure === right.needDefaultPointFigure &&
  left.needDefaultXAxisFigure === right.needDefaultXAxisFigure &&
  left.needDefaultYAxisFigure === right.needDefaultYAxisFigure;

/** A main-button press on the chart without Shift or Ctrl, until its release. */
type ChartPress = {
  x: number;
  y: number;
  /** The finished measure on the chart at the press; a click removes it. */
  measure: string | null;
  /** Off the drawings, with no tool armed: a click clears the selection. */
  free: boolean;
};

/** A text note drawn and waiting for its text. */
type NewTextNote = {
  id: string;
  points: ChartDrawingPoint[];
  pane: DrawingPane;
};

/** A press on a drawing, from `onPressedMoveStart` to `onPressedMoveEnd`. */
type Press = {
  id: string;
  paneId: string;
  before: Drawing;
  /** The points (px) when the press started. */
  pixels: Coordinate[] | null;
  handle: DrawingHandleName | null;
  pointIndex: number | null;
  /** Ctrl+drag: a copy moves, the drawing stays. */
  clone: boolean;
  /** The other selected drawings on the pane, moved along. */
  others: Drawing[];
  /** Where the others are now. */
  moved: Map<string, Drawing>;
  /** The magnet of the overlay while the press lasts. */
  mode: DrawingMagnet;
  /** A handle that changes properties was dragged: the drawing as it is now. */
  edited: Drawing | null;
};

/** The view before a zoom of the zoom tool. */
type ZoomView = { barSpace: number; timestamp: number };

const IN_PROGRESS_KINDS: ReadonlySet<DrawingArm["kind"]> = new Set([
  "drawing",
  "glyph",
]);

export function createDrawingController(
  options: DrawingControllerOptions
): DrawingController {
  const { chart, symbolKey, storage, drawingsEnabled, target, styles } =
    options;
  const { onChange, onSaved } = options;
  const isRegistered = options.isOverlayRegistered ?? (() => true);
  const modifiers = options.modifiers ?? { get: () => NO_MODIFIER_KEYS };
  const transients = options.transients ?? null;
  const clipboard = options.clipboard ?? null;
  const push = options.push ?? (() => undefined);
  const now = options.now ?? Date.now;
  const createId = options.createId ?? createDrawingId;

  let settings = options.settings;
  let magnet = options.magnet;
  let timeframe = options.timeframe;
  let hideAfter = options.hideAfter;

  /** Every stored drawing of the symbol (also the ones this chart does not draw). */
  const stored = new Map<string, Drawing>();
  /** The drawings with an overlay here: its pane and template. */
  const drawn = new Map<string, DrawnOverlay>();
  /** Overlays drawn with `extendData.selected`. */
  const selectedFlags = new Set<string>();
  /** The overlay drawn with `extendData.timeLabels` (`timeLabelled`), or `null`. */
  let timeLabelFlag: string | null = null;
  /** Overlays removed to be drawn again: their `onRemoved` is not a removal. */
  const quiet = new Set<string>();
  /** Drawings drawn from a preview instead of the storage. */
  const previewed = new Set<string>();
  const views: ZoomView[] = [];

  let state = IDLE_DRAWING_STATE;
  let armed: DrawingArm | null = null;
  let pending: PendingOverlay | null = null;
  let newNote: NewTextNote | null = null;
  let selection: DrawingSelection | null = null;
  let textEdit: TextNoteEdit | null = null;
  let settingsRequest: DrawingSettingsRequest | null = null;
  let tableCell: TableCell | null = null;
  let hovered: HoveredDrawing | null = null;
  let press: Press | null = null;
  /** The main-button press on the chart being made (`pointerDown` to `pointerUp`). */
  let chartPress: ChartPress | null = null;
  /** The finished measure on the chart: a further click or Esc removes it. */
  let measured: string | null = null;
  /** A click on an overlay is being handled: the engine's select/deselect calls follow it. */
  let clicking = false;
  /**
   * The drawing klinecharts holds as clicked, from its `onSelected` to its `onDeselected`. Only
   * a click on the chart moves the engine's choice, and the engine keeps it through a removal
   * and matches it by id, so a drawing drawn again with that id is still the clicked one.
   */
  let engineClicked: string | null = null;
  /**
   * The saved drawing klinecharts still holds as hovered while the pointer cannot be on it: it
   * was hidden, made invisible or removed under the hover. The engine ends a hover only on a
   * pointer move on the chart (it keeps it while the pointer is off the chart) and matches it
   * by id, so it would draw that drawing's handles as soon as the drawing is shown again.
   */
  let staleHover: string | null = null;
  /** The drawings whose default figures are off, by id (`syncEngineLook`). */
  const engineLookOff = new Map<string, EngineLookOff>();
  let restored = false;
  let loadGeneration = 0;
  let disposed = false;
  let writes: Promise<void> = Promise.resolve();
  let unsubscribeStorage: (() => void) | null = null;
  let unsubscribeTransients: (() => void) | null = null;

  // --- reading -------------------------------------------------------------------------------

  const templateOf = (tool: DrawingTool) =>
    DRAWING_TOOL_DEFINITIONS[tool].overlay;
  const indicators = (): PaneIndicator[] =>
    chart.getIndicators().map(({ id, paneId }) => ({ id, paneId }));
  const paneIdOf = (
    drawing: Drawing,
    panes: readonly PaneIndicator[] = indicators()
  ): string | null =>
    drawingShownOn(drawing.sync, target) &&
    isRegistered(templateOf(drawing.tool))
      ? drawingPaneId(drawing.pane, panes)
      : null;
  const isVisible = (drawing: Drawing) =>
    settings.visible &&
    !drawing.hidden &&
    (timeframe === null ||
      visibleOnInterval(drawing.visibility, timeframe.interval)) &&
    (hideAfter === null || latestDrawingTime(drawing) <= hideAfter);
  const isLocked = (drawing: Drawing) =>
    drawing.locked || settings.lockDrawings || armed?.kind === "eraser";
  const isSelected = (id: string) =>
    selection?.kind === "stored" && selection.ids.includes(id);
  const selectedIds = (): readonly string[] =>
    selection?.kind === "stored" ? selection.ids : [];
  const topZIndex = () =>
    Math.max(-1, ...[...stored.values()].map(({ zIndex }) => zIndex));
  const labelOf = (drawing: Drawing) =>
    DRAWING_TOOL_DEFINITIONS[drawing.tool].label;

  const sameDrawing = (left: Drawing, right: Drawing) => {
    const diff = diffDrawings(new Map([[left.id, left]]), [right]);
    return (
      diff.create.length === 0 &&
      diff.update.length === 0 &&
      diff.remove.length === 0
    );
  };

  /** The overlay points of a drawing. */
  const overlayPoints = (drawing: Drawing): Array<Partial<Point>> =>
    drawing.points.map(({ timestamp, value }) => ({ timestamp, value }));

  /** Overlay points kept as a drawing's points: a fixed-point tool keeps its own count. */
  const fitted = (
    tool: DrawingTool,
    points: ReadonlyArray<Partial<Point>>
  ): Array<Partial<Point>> => {
    const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
    return rule.kind === "fixed" && points.length > rule.count
      ? points.slice(0, rule.count)
      : [...points];
  };

  const pixelsOf = (
    points: ReadonlyArray<Partial<Point>>,
    paneId: string
  ): Coordinate[] | null => {
    const converted = chart.convertToPixel(
      points.map((point) => ({ ...point })),
      { paneId }
    );
    const list = Array.isArray(converted) ? converted : [converted];
    const pixels: Coordinate[] = [];
    for (const { x, y } of list) {
      if (
        x === undefined ||
        y === undefined ||
        !Number.isFinite(x) ||
        !Number.isFinite(y)
      ) {
        return null;
      }
      pixels.push({ x, y });
    }
    return pixels;
  };

  const pointsAt = (
    pixels: readonly Coordinate[],
    paneId: string
  ): Array<Partial<Point>> => {
    const converted = chart.convertFromPixel(
      pixels.map(({ x, y }) => ({ x, y })),
      { paneId }
    );
    return Array.isArray(converted) ? converted : [converted];
  };

  /**
   * A parallel channel's third point at the start of the parallel line through `through`
   * (`parallelChannelStart`), at the first point's time: the drawing stays the same and the
   * point's handle and axis labels sit on it, not where the pointer was. `null`
   * for another tool, a missing point or a point off the pixel scale.
   */
  const parallelStartPoint = (
    tool: DrawingTool,
    points: ReadonlyArray<Partial<Point>>,
    through: Partial<Point>,
    paneId: string
  ): Partial<Point> | null => {
    const [a, b] = points;
    if (tool !== "parallelChannel" || a === undefined || b === undefined) {
      return null;
    }
    const [first, second, third] = pixelsOf([a, b, through], paneId) ?? [];
    if (first === undefined || second === undefined || third === undefined) {
      return null;
    }
    const [start] = pointsAt(
      [parallelChannelStart(first, second, third)],
      paneId
    );
    if (start?.value === undefined) {
      return null;
    }
    // A vertical base line keeps the parallel line at the third point's time.
    return first.x === second.x
      ? { ...through, value: start.value }
      : {
          ...through,
          timestamp: a.timestamp,
          dataIndex: a.dataIndex,
          value: start.value,
        };
  };

  /**
   * A Fib channel's third point one channel width from the base line through `through`, at
   * the first point's time (`fibChannelStart`; on a vertical base line, at the first point's
   * price): the levels stay the same and the point's handle and axis labels sit on the width
   * line, not where the pointer was. `null` for another tool, a missing point or price, or a
   * point off the pixel scale.
   */
  const fibChannelStartPoint = (
    tool: DrawingTool,
    points: ReadonlyArray<Partial<Point>>,
    through: Partial<Point>,
    paneId: string
  ): Partial<Point> | null => {
    const [a, b] = points;
    if (
      tool !== "fibChannel" ||
      a?.value === undefined ||
      b?.value === undefined ||
      through.value === undefined
    ) {
      return null;
    }
    const [first, second, third] = pixelsOf([a, b, through], paneId) ?? [];
    if (first === undefined || second === undefined || third === undefined) {
      return null;
    }
    const start = fibChannelStart(
      { x: first.x, value: a.value },
      { x: second.x, value: b.value },
      { x: third.x, value: through.value }
    );
    // At the first point's x the point takes its time; on a vertical base it keeps its own.
    return start.x === first.x
      ? {
          ...through,
          timestamp: a.timestamp,
          dataIndex: a.dataIndex,
          value: start.value,
        }
      : { ...through, value: start.value };
  };

  /**
   * Where a channel keeps its third point so that its handle sits on the drawing: a parallel
   * channel's at the start of its parallel line, a Fib channel's at the start of its width
   * line. `null` for the other tools.
   */
  const keptThirdPoint = (
    tool: DrawingTool,
    points: ReadonlyArray<Partial<Point>>,
    through: Partial<Point>,
    paneId: string
  ): Partial<Point> | null =>
    parallelStartPoint(tool, points, through, paneId) ??
    fibChannelStartPoint(tool, points, through, paneId);

  const barTimes = () => chart.getDataList().map(({ timestamp }) => timestamp);

  /** One bar (ms): the interval's, else the spacing of the last two bars. */
  const barMs = (): number | null => {
    if (timeframe !== null) {
      return timeframe.barMs;
    }
    const data = chart.getDataList();
    const last = data[data.length - 1];
    const previous = data[data.length - 2];
    return last === undefined || previous === undefined
      ? null
      : last.timestamp - previous.timestamp;
  };

  const tick = () => {
    const size = options.tickSize?.() ?? null;
    if (size !== null && size > 0) {
      return size;
    }
    return 10 ** -(chart.getSymbol()?.pricePrecision ?? 2);
  };

  /**
   * The value a point snaps to among the indicator values of its bar (and, on the candle pane,
   * the bar's open, high, low and close), for "Snap to indicators" with the magnet `mode`.
   */
  const snappedValue = (
    point: Partial<Point>,
    paneId: string,
    pointerY: number | undefined,
    mode: DrawingMagnet
  ): number | null => {
    const index = point.dataIndex;
    if (
      index === undefined ||
      pointerY === undefined ||
      !snapsToIndicators(mode, settings.snapToIndicators)
    ) {
      return null;
    }
    const values = chart
      .getIndicators({ paneId })
      .flatMap((indicator) => indicatorValuesAt(indicator, index));
    const bar = chart.getDataList()[index];
    if (paneId === DRAWINGS_PANE_ID && bar !== undefined) {
      values.push(bar.open, bar.high, bar.low, bar.close);
    }
    const candidates = values.flatMap((value) => {
      const pixels = pixelsOf(
        [{ dataIndex: index, timestamp: point.timestamp, value }],
        paneId
      );
      const [pixel] = pixels ?? [];
      return pixel === undefined ? [] : [{ value, y: pixel.y }];
    });
    return snapValue(pointerY, candidates, mode, DRAWING_MAGNET_SENSITIVITY);
  };

  // --- state -----------------------------------------------------------------------------------

  const summaryOf = (drawing: Drawing): DrawingSummary => ({
    id: drawing.id,
    tool: drawing.tool,
    label: labelOf(drawing),
    pane: drawing.pane,
    hidden: drawing.hidden,
    locked: drawing.locked,
    zIndex: drawing.zIndex,
    group: drawing.group,
    selected: isSelected(drawing.id),
  });

  const onChart = (): Drawing[] =>
    [...drawn.keys()].flatMap((id) => {
      const drawing = stored.get(id);
      return drawing === undefined ? [] : [drawing];
    });

  const removable = () =>
    onChart().filter(
      (drawing) => settings.alwaysRemoveLocked || !drawing.locked
    );

  const publish = () => {
    if (disposed) {
      return;
    }
    const ids = selectedIds();
    const primaryId = ids[ids.length - 1];
    const primary = primaryId === undefined ? undefined : stored.get(primaryId);
    state = {
      armed,
      selection,
      selected:
        primary === undefined
          ? null
          : { id: primary.id, tool: primary.tool, locked: primary.locked },
      drawingCount: drawn.size,
      removableCount: removable().length,
      summaries: onChart()
        .map(summaryOf)
        .sort((left, right) => right.zIndex - left.zIndex),
      textEdit,
      settingsRequest,
      tableCell,
      zoomed: views.length > 0,
      measureShown: measured !== null,
    };
    onChange(state);
  };

  // --- overlays ------------------------------------------------------------------------------

  /**
   * The drawing that shows its time band and point time labels on the time axis
   * (`extendData.timeLabels`, `pointTimeLabelFigures`), or `null`: klinecharts shows them on
   * the overlay it holds as clicked, and the clicked drawing out of the selection shows none
   * (`engineLookOf`).
   */
  const timeLabelled = (): string | null =>
    engineClicked !== null && isSelected(engineClicked) ? engineClicked : null;

  const overlayData = (drawing: Drawing): SavedDrawingOverlayData => ({
    ...drawingOverlayData(drawing),
    selected: isSelected(drawing.id),
    hovered: hovered?.kind === "stored" && hovered.id === drawing.id,
    timeLabels: timeLabelled() === drawing.id,
  });

  /**
   * Sends an overlay update; its `extendData` replaces the overlay's own, so a shorter list
   * keeps no old tail and a template's cache by object identity reads the new data
   * (`overrideOverlayData`).
   */
  const override = (update: Partial<DrawingControllerOverlay>) =>
    overrideOverlayData(chart, update);

  const overlayUpdate = (
    drawing: Drawing
  ): Partial<DrawingControllerOverlay> => ({
    id: drawing.id,
    lock: isLocked(drawing),
    visible: isVisible(drawing),
    zLevel: drawing.zIndex,
    points: overlayPoints(drawing),
    extendData: overlayData(drawing),
    styles: styles(drawing),
  });

  const removeOverlayQuietly = (id: string) => {
    quiet.add(id);
    chart.removeOverlay({ id });
    quiet.delete(id);
    drawn.delete(id);
    selectedFlags.delete(id);
  };

  /**
   * Creates, updates or removes the overlay of `drawing`. On another pane, or as a tool of
   * another template (the pitchforks' Style), the overlay is made again.
   */
  const draw = (drawing: Drawing) => {
    const paneId = paneIdOf(drawing);
    const template = templateOf(drawing.tool);
    const current = drawn.get(drawing.id);
    if (
      current !== undefined &&
      (current.paneId !== paneId || current.template !== template)
    ) {
      removeOverlayQuietly(drawing.id);
    }
    if (paneId === null) {
      return;
    }
    if (drawn.has(drawing.id)) {
      override(overlayUpdate(drawing));
      return;
    }
    const created = chart.createOverlay({
      ...overlayUpdate(drawing),
      id: drawing.id,
      name: template,
      groupId: DRAWINGS_GROUP_ID,
      paneId,
      mode: magnet,
      modeSensitivity: DRAWING_MAGNET_SENSITIVITY,
      ...callbacks,
    });
    if (typeof created === "string") {
      drawn.set(drawing.id, { paneId, template });
      if (isSelected(drawing.id)) {
        selectedFlags.add(drawing.id);
      }
      // The new overlay has its template's default figures; it may be the engine's clicked or
      // hovered one.
      engineLookOff.delete(drawing.id);
      syncEngineLook();
    }
  };

  /**
   * Sends the overlay data of a saved drawing again: its hover changed. The engine does not
   * repaint on a hover of an overlay with hover callbacks, so this update repaints it too. A
   * preview and a pressed drawing keep the data they show.
   */
  const reflag = (id: string) => {
    const drawing = stored.get(id);
    if (
      drawing !== undefined &&
      drawn.has(id) &&
      !previewed.has(id) &&
      press?.id !== id
    ) {
      override({ id, extendData: overlayData(drawing) });
    }
  };

  /**
   * Shows the selection on the overlays: `extendData.selected` on the selected drawings and
   * `timeLabels` on the one the engine holds as clicked (`timeLabelled`). The engine's clicked
   * drawing moves without a selection change too, so its select and deselect calls flag again.
   */
  const flagSelection = () => {
    const wanted = new Set(selectedIds());
    const labelled = timeLabelled();
    const changed = new Set([
      ...[...selectedFlags].filter((id) => !wanted.has(id)),
      ...[...wanted].filter((id) => !selectedFlags.has(id)),
      ...(labelled === timeLabelFlag
        ? []
        : [timeLabelFlag, labelled].filter((id) => id !== null)),
    ]);
    timeLabelFlag = labelled;
    changed.forEach((id) => {
      if (wanted.has(id)) {
        selectedFlags.add(id);
      } else {
        selectedFlags.delete(id);
      }
      const drawing = stored.get(id);
      if (drawing !== undefined && drawn.has(id)) {
        override({ id, extendData: overlayData(drawing) });
      }
    });
  };

  /** The default figures of the overlay `id` as they are now; `null` without the overlay. */
  const defaultFiguresOf = (id: string): DrawingDefaultFigures | null => {
    const [overlay] = chart.getOverlays({ id });
    return overlay === undefined
      ? null
      : {
          needDefaultPointFigure: overlay.needDefaultPointFigure,
          needDefaultXAxisFigure: overlay.needDefaultXAxisFigure,
          needDefaultYAxisFigure: overlay.needDefaultYAxisFigure,
        };
  };

  /**
   * Sends the default figures of a saved drawing with its overlay data: klinecharts repaints an
   * overlay on a data change, not on a change of these flags. A preview and a pressed drawing
   * keep the data they show; their next update paints the figures.
   */
  const refigure = (id: string, figures: DrawingDefaultFigures) => {
    const drawing = stored.get(id);
    if (drawing === undefined || !drawn.has(id)) {
      return;
    }
    override(
      previewed.has(id) || press?.id === id
        ? { id, ...figures }
        : { id, ...figures, extendData: overlayData(drawing) }
    );
  };

  /**
   * The default figures the drawing `id` shows while the engine's look of it is not true, or
   * `null` while it is. klinecharts draws the handles of the overlay it holds as clicked or
   * hovered, and the axis labels of the clicked one. The clicked drawing out of the selection
   * (Esc, a selection made without a click, a removal undone) shows no axis labels, and its
   * handles only under the pointer, as on any other drawing. The drawing the engine still holds
   * as hovered while the pointer cannot be on it (`staleHover`) shows no handles unless it is
   * the selected clicked one.
   */
  const engineLookOf = (
    id: string,
    template: DrawingDefaultFigures
  ): DrawingDefaultFigures | null => {
    const clickedOut = engineClicked === id && !isSelected(id);
    if (!clickedOut && staleHover !== id) {
      return null;
    }
    const pointed = hovered?.kind === "stored" && hovered.id === id;
    const shown: DrawingDefaultFigures = {
      needDefaultPointFigure:
        template.needDefaultPointFigure &&
        (pointed || (engineClicked === id && !clickedOut)),
      needDefaultXAxisFigure: template.needDefaultXAxisFigure && !clickedOut,
      needDefaultYAxisFigure: template.needDefaultYAxisFigure && !clickedOut,
    };
    return sameFigures(shown, template) ? null : shown;
  };

  /**
   * Keeps the engine's look of the drawings it holds as clicked (`engineClicked`) or as
   * hovered (`staleHover`) true to the selection and the pointer (`engineLookOf`). klinecharts
   * moves its clicked overlay only on a click and its hovered one only on a pointer move on the
   * chart. While its look of a drawing is not true, that drawing's default figures are off;
   * once it is true again, or the engine clicks or hovers elsewhere, its template's figures are
   * back.
   */
  const syncEngineLook = () => {
    if (disposed) {
      engineLookOff.clear();
      return;
    }
    const ids = new Set(engineLookOff.keys());
    [engineClicked, staleHover].forEach((id) => {
      if (id !== null && drawn.has(id)) {
        ids.add(id);
      }
    });
    ids.forEach((id) => {
      const off = engineLookOff.get(id);
      const template = drawn.has(id)
        ? (off?.template ?? defaultFiguresOf(id))
        : null;
      const shown = template === null ? null : engineLookOf(id, template);
      if (template === null || shown === null) {
        if (off !== undefined) {
          engineLookOff.delete(id);
          refigure(id, off.template);
        }
        return;
      }
      engineLookOff.set(id, { template, shown });
      if (!sameFigures(off?.shown ?? template, shown)) {
        refigure(id, shown);
      }
    });
  };

  const setSelection = (next: DrawingSelection | null) => {
    selection =
      next !== null && next.kind === "stored" && next.ids.length === 0
        ? null
        : next;
    flagSelection();
    syncEngineLook();
  };

  /** Drops `ids` from the selection; returns whether it changed. */
  const unselect = (ids: readonly string[]): boolean => {
    if (selection === null) {
      return false;
    }
    if (selection.kind === "transient") {
      if (!ids.includes(selection.id)) {
        return false;
      }
      setSelection(null);
      return true;
    }
    const kept = selection.ids.filter((id) => !ids.includes(id));
    if (kept.length === selection.ids.length) {
      return false;
    }
    setSelection({ kind: "stored", ids: kept });
    return true;
  };

  /**
   * Drops the selected drawings this chart does not show: hidden, off on the chart's interval,
   * after the replay cursor, or not drawn here. A drawing the user cannot see does not stay
   * selected, so its floating toolbar closes. Returns whether the selection changed.
   */
  const unselectUnseen = (): boolean =>
    unselect(
      selectedIds().filter((id) => {
        const drawing = stored.get(id);
        return drawing === undefined || !drawn.has(id) || !isVisible(drawing);
      })
    );

  /**
   * Ends the hover of a saved drawing this chart does not show: hidden, off on the chart's
   * interval, after the replay cursor, or not drawn here. The pointer cannot be on it, but the
   * engine still holds it as hovered (`staleHover`), so shown again it has no handles until the
   * pointer is on it.
   */
  const unhoverUnseen = () => {
    const drawing =
      hovered?.kind === "stored" ? stored.get(hovered.id) : undefined;
    if (
      drawing === undefined ||
      (drawn.has(drawing.id) && isVisible(drawing))
    ) {
      return;
    }
    hovered = null;
    staleHover = drawing.id;
    reflag(drawing.id);
    syncEngineLook();
  };

  // --- persistence and history ---------------------------------------------------------------

  const report = (
    operation: "load" | "save" | "remove",
    reason: Error | string | null | undefined
  ) =>
    options.onStorageError?.(
      drawingStorageError(
        operation,
        symbolKey,
        errorOf(reason),
        operation === "load" ? "read" : "write"
      )
    );

  /** Storage writes run one after another, in the order of the changes. */
  const persist = (
    operation: "save" | "remove",
    write: () => Promise<void>
  ) => {
    writes = writes
      .then(write)
      .then(onSaved, (reason: Error | string) => report(operation, reason));
  };

  /** Stores and draws `next` (new drawings or new versions of stored ones). */
  const putDrawings = (next: readonly Drawing[]) => {
    if (disposed || next.length === 0) {
      return;
    }
    next.forEach((drawing) => {
      stored.set(drawing.id, drawing);
      previewed.delete(drawing.id);
      draw(drawing);
    });
    const saved = [...next];
    persist("save", () =>
      saved.reduce<Promise<void>>(
        (chain, drawing) =>
          chain.then(() => storage.upsert(symbolKey, drawing)),
        Promise.resolve()
      )
    );
    // Hide, Visibility on intervals, or an undo of Show.
    unhoverUnseen();
    unselectUnseen();
    publish();
  };

  /** Removes stored drawings from the chart and the storage. */
  const removeStored = (ids: readonly string[]) => {
    if (disposed) {
      return;
    }
    const present = ids.filter((id) => stored.has(id));
    if (present.length === 0) {
      return;
    }
    present.forEach((id) => {
      stored.delete(id);
      previewed.delete(id);
      if (drawn.has(id)) {
        chart.removeOverlay({ id });
        drawn.delete(id);
      }
    });
    unselect(present);
    if (tableCell !== null && present.includes(tableCell.id)) {
      tableCell = null;
    }
    persist("remove", () => storage.remove(symbolKey, present));
    publish();
  };

  const historyTarget: DrawingHistoryTarget = {
    put: putDrawings,
    remove: removeStored,
  };

  /** Records the change from `before` to `after` on the undo history. */
  const record = (
    command: DrawingCommand,
    before: readonly Drawing[],
    after: readonly Drawing[]
  ) => {
    const subjects = before.length > 0 ? before : after;
    const entry = drawingChangeEntry(
      drawingCommandLabel(command, subjects.map(labelOf)),
      before,
      after,
      historyTarget
    );
    if (entry !== null) {
      push(entry);
    }
  };

  /** Edits the stored drawings `ids` with `edit` in one undo entry; returns whether any changed. */
  const change = (
    command: DrawingCommand,
    ids: readonly string[],
    edit: (drawing: Drawing) => Drawing | null
  ): boolean => {
    const before: Drawing[] = [];
    const after: Drawing[] = [];
    ids.forEach((id) => {
      const drawing = stored.get(id);
      const next = drawing === undefined ? null : edit(drawing);
      if (
        drawing !== undefined &&
        next !== null &&
        !sameDrawing(drawing, next)
      ) {
        before.push(drawing);
        after.push({ ...next, updatedAt: now() });
      }
    });
    if (after.length === 0) {
      return false;
    }
    putDrawings(after);
    record(command, before, after);
    return true;
  };

  /** Removes stored drawings in one undo entry. */
  const removeWithHistory = (
    command: DrawingCommand,
    ids: readonly string[]
  ): boolean => {
    const before = ids.flatMap((id) => {
      const drawing = stored.get(id);
      return drawing === undefined ? [] : [drawing];
    });
    if (before.length === 0) {
      return false;
    }
    removeStored(before.map(({ id }) => id));
    record(command, before, []);
    return true;
  };

  /** Adds new drawings in one undo entry and selects them. */
  const addWithHistory = (
    command: DrawingCommand,
    added: readonly Drawing[]
  ) => {
    if (added.length === 0) {
      return;
    }
    putDrawings(added);
    record(command, [], added);
    setSelection({ kind: "stored", ids: added.map(({ id }) => id) });
    publish();
  };

  // --- arming --------------------------------------------------------------------------------

  const arm = (next: DrawingArm) => {
    if (disposed) {
      return;
    }
    const drawingTool = next.kind === "drawing" || next.kind === "glyph";
    if ((drawingTool || next.kind === "eraser") && !drawingsEnabled) {
      return;
    }
    if (drawingTool && !isRegistered(templateOf(next.tool))) {
      return;
    }
    if (next.kind === "zoom" && !isRegistered(ZOOM_OVERLAY_NAME)) {
      return;
    }
    removeInProgressOverlay(chart);
    const wasEraser = armed?.kind === "eraser";

    switch (next.kind) {
      case "drawing":
      case "glyph": {
        const created = chart.createOverlay({
          id: createId(),
          name: templateOf(next.tool),
          groupId: DRAWINGS_GROUP_ID,
          paneId: DRAWINGS_PANE_ID,
          mode: magnet,
          modeSensitivity: DRAWING_MAGNET_SENSITIVITY,
          lock: false,
          visible: true,
          styles: styles(next.tool),
          ...(next.kind === "glyph"
            ? { extendData: { glyph: next.glyph } }
            : {}),
          ...callbacks,
        });
        if (typeof created !== "string") {
          return;
        }
        pending = { id: created, arm: next };
        break;
      }
      case "measure":
      case "zoom": {
        // The zoom tool starts with its press: a drag is the range, a click its first edge.
        const created = chart.createOverlay({
          id: createId(),
          name:
            next.kind === "measure"
              ? MEASURE_OVERLAY_NAME
              : ZOOM_PRESS_OVERLAY_NAME,
          groupId: next.kind === "measure" ? MEASURE_GROUP_ID : ZOOM_GROUP_ID,
          paneId: DRAWINGS_PANE_ID,
          ...toolCallbacks,
        });
        if (typeof created !== "string") {
          return;
        }
        pending = { id: created, arm: next, zoomPress: next.kind === "zoom" };
        break;
      }
      case "forecast":
      case "eraser":
        // The forecast tool creates its own overlay once it sees the armed tool.
        break;
    }
    clearMeasure();
    armed = next;
    setSelection(null);
    if (wasEraser !== (next.kind === "eraser")) {
      relock();
    }
    publish();
  };

  /** Removes the finished measure; returns whether one was on the chart. */
  const clearMeasure = (): boolean => {
    const id = measured;
    if (id === null) {
      return false;
    }
    measured = null;
    chart.removeOverlay({ id });
    return true;
  };

  const disarmNow = () => {
    const wasEraser = armed?.kind === "eraser";
    removeInProgressOverlay(chart);
    pending = null;
    armed = null;
    if (wasEraser) {
      relock();
    }
  };

  /** Applies the lock of every drawn overlay (the eraser locks them all). */
  const relock = () => {
    drawn.forEach((_overlay, id) => {
      const drawing = stored.get(id);
      if (drawing !== undefined) {
        chart.overrideOverlay({ id, lock: isLocked(drawing) });
      }
    });
  };

  const revisible = () => {
    drawn.forEach((_overlay, id) => {
      const drawing = stored.get(id);
      if (drawing !== undefined) {
        chart.overrideOverlay({ id, visible: isVisible(drawing) });
      }
    });
  };

  // --- overlay events ------------------------------------------------------------------------

  /**
   * The points a new drawing keeps of its overlay's points: a fixed-point tool its own count;
   * a path, a polyline and the ghost feed their vertices without a double-click's trailing
   * point (and a polyline without the click on its first vertex that closed it); a stroke
   * every point.
   */
  const placedPoints = (
    tool: DrawingTool,
    paneId: string,
    points: ReadonlyArray<Partial<Point>>
  ): Array<Partial<Point>> => {
    const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
    if (rule.kind === "fixed" || rule.input === "freehand") {
      return fitted(tool, points);
    }
    const pixels = pixelsOf(points, paneId);
    if (pixels === null) {
      return [...points];
    }
    const vertices =
      rule.input === "closing_clicks"
        ? polylineVertices(pixels)
        : openVertices(pixels);
    return points.slice(0, vertices.length);
  };

  /** The Settings tab a placed drawing opens on, `null` for none. */
  const placedSettingsTab = (tool: DrawingTool): DrawingSettingsTab | null => {
    if (options.placedSettingsTab !== undefined) {
      return options.placedSettingsTab(tool);
    }
    return isTextTool(tool) ? "text" : null;
  };

  /**
   * The drawing of a new text note, not stored: on top, with the new drawings' sync, the
   * default style and no text; `null` when its point does not fit the tool.
   */
  const newNoteDrawing = (note: NewTextNote): Drawing | null =>
    newDrawing(
      newDrawingBase({
        id: note.id,
        zIndex: topZIndex() + 1,
        updatedAt: now(),
        pane: note.pane,
        sync: drawingSyncFor(settings.newDrawingSync, target),
      }),
      "textNote",
      note.points
    );

  /**
   * Saves a placed drawing. `kept`: its overlay in progress stays as the drawing's overlay;
   * otherwise it is gone and the drawing gets a new one.
   */
  const finishDrawing = (
    id: string,
    tool: DrawingTool,
    paneId: string,
    points: ReadonlyArray<Partial<Point>>,
    current: DrawingArm,
    kept: boolean
  ) => {
    const pane = drawingPaneAt(paneId, indicators());
    if (tool === "textNote") {
      const complete = completeDrawingPoints(fitted(tool, points));
      if (complete === null) {
        chart.removeOverlay({ id });
        armed = null;
        publish();
        return;
      }
      const note: NewTextNote = { id, points: complete, pane };
      const draft = newNoteDrawing(note);
      armed = null;
      if (draft === null) {
        chart.removeOverlay({ id });
        publish();
        return;
      }
      newNote = note;
      textEdit = { id, text: "", isNew: true, draft };
      publish();
      return;
    }
    const base = newDrawingBase({
      id,
      zIndex: topZIndex() + 1,
      updatedAt: now(),
      pane,
      sync: drawingSyncFor(settings.newDrawingSync, target),
    });
    const created = newDrawing(base, tool, placedPoints(tool, paneId, points));
    if (created === null) {
      // A point outside the bars has no time; such a drawing cannot be kept.
      chart.removeOverlay({ id });
      armed = null;
      publish();
      return;
    }
    const placed: Drawing =
      current.kind === "glyph" &&
      (created.tool === "emoji" || created.tool === "icon")
        ? {
            ...created,
            properties: { ...created.properties, glyph: current.glyph },
          }
        : created;
    // What the drawing takes from the chart is part of its creation (one undo entry).
    const drawing = options.completeDrawing?.(placed) ?? placed;
    if (kept) {
      drawn.set(id, { paneId, template: templateOf(tool) });
    }
    armed = null;
    const tab = placedSettingsTab(drawing.tool);
    if (tab !== null) {
      settingsRequest = { kind: "stored", ids: [drawing.id], tab };
    }
    putDrawings([drawing]);
    record("create", [], [drawing]);
    // Keep drawing: the same saved tool arms again (never measure, zoom or the forecast).
    if (settings.keepDrawing) {
      arm(current);
    }
  };

  /**
   * Zooms to the bars from the range's first point to its last (either order): the two
   * clicks, or the press and the release of a drag (whose points lie between bars, each edge
   * taking the bar it is over).
   */
  const zoomTo = (points: ReadonlyArray<Partial<Point>>) => {
    const first = points[0]?.timestamp;
    const last = points[points.length - 1]?.timestamp;
    const width = chart.getSize(DRAWINGS_PANE_ID, "main")?.width;
    const bar = barMs();
    if (
      points.length < 2 ||
      first === undefined ||
      last === undefined ||
      width === undefined ||
      bar === null
    ) {
      return;
    }
    const times = barTimes();
    const edges = [first, last].map((time) =>
      Math.floor(barIndexOf(time, times, bar))
    );
    const from = Math.min(...edges);
    const to = Math.max(...edges);
    const bars = to - from + 1;
    if (!(bars > 0)) {
      return;
    }
    const data = chart.getDataList();
    const { to: visibleTo } = chart.getVisibleRange();
    const right = data[Math.min(visibleTo, data.length) - 1];
    if (right !== undefined) {
      views.push({
        barSpace: chart.getBarSpace().bar,
        timestamp: right.timestamp,
      });
    }
    chart.setBarSpace(width / bars);
    chart.scrollToTimestamp(timestampAtBarIndex(to, times, bar));
  };

  /**
   * The zoom tool's press was a click (no move while pressed, so its one point): the range of
   * two clicks goes on from it. The library sends the click after the release that ended the
   * press (klinecharts `_mouseUpHandler`: mouse up, then the click), so the range made here
   * takes that click as its first, as when it was armed.
   */
  const zoomClicks = (current: DrawingArm) => {
    const created = chart.createOverlay({
      id: createId(),
      name: ZOOM_OVERLAY_NAME,
      groupId: ZOOM_GROUP_ID,
      paneId: DRAWINGS_PANE_ID,
      ...toolCallbacks,
    });
    if (typeof created !== "string") {
      armed = null;
      publish();
      return;
    }
    pending = { id: created, arm: current };
  };

  const drawEnded = ({ overlay }: DrawingControllerEvent) => {
    if (disposed || pending === null || pending.id !== overlay.id) {
      return;
    }
    const { arm: current, zoomPress = false } = pending;
    pending = null;
    switch (current.kind) {
      case "drawing":
      case "glyph":
        finishDrawing(
          overlay.id,
          current.tool,
          overlay.paneId,
          overlay.points,
          current,
          true
        );
        return;
      case "zoom":
        if (zoomPress && overlay.points.length < 2) {
          chart.removeOverlay({ id: overlay.id });
          zoomClicks(current);
          return;
        }
        zoomTo(overlay.points);
        chart.removeOverlay({ id: overlay.id });
        armed = null;
        publish();
        return;
      case "measure":
        // The measure stays on the chart until a further click or Esc.
        measured = overlay.id;
        armed = null;
        publish();
        return;
      case "forecast":
      case "eraser":
        armed = null;
        publish();
        return;
    }
  };

  /** A position placed with a tap (never drawn, so not placed by its template) gets its levels. */
  const placeTappedPosition = (
    tool: PositionTool,
    points: Array<Partial<Point>>,
    paneId: string
  ) => {
    const [entry] = points;
    const height = chart.getSize(paneId, "main")?.height;
    if (entry === undefined || height === undefined) {
      return;
    }
    const [top, bottom] = pointsAt(
      [
        { x: 0, y: 0 },
        { x: 0, y: height },
      ],
      paneId
    );
    const priceSpan =
      top?.value === undefined || bottom?.value === undefined
        ? 0
        : Math.abs(top.value - bottom.value);
    const placed = placedPositionPoints(
      tool,
      entry,
      positionPlacementScale(chart.getDataList(), barMs(), priceSpan)
    );
    const [, profit, stop] = placed ?? [];
    if (profit !== undefined && stop !== undefined) {
      points[1] = profit;
      points[2] = stop;
    }
  };

  /**
   * A click on a polyline's first vertex closes it there: the drawing ends with
   * the vertices before that click. Runs after the engine's handling of the event at `step`:
   * a click went on to the next step, a move did not.
   */
  const closeOnFirstVertex = (
    drawing: PendingOverlay,
    tool: DrawingTool,
    paneId: string,
    points: ReadonlyArray<Partial<Point>>,
    step: number
  ) => {
    if (disposed || pending !== drawing) {
      return;
    }
    const [overlay] = chart.getOverlays({ id: drawing.id });
    if (
      overlay === undefined ||
      overlay.currentStep === -1 ||
      overlay.currentStep <= step
    ) {
      return;
    }
    const clicks = points.slice(0, step);
    const pixels = pixelsOf(clicks, paneId);
    if (pixels === null || !closesOnFirstVertex(pixels)) {
      return;
    }
    pending = null;
    removeOverlayQuietly(drawing.id);
    finishDrawing(drawing.id, tool, paneId, clicks, drawing.arm, false);
  };

  /**
   * The point of a new drawing at the pointer, on a move and on a click (the engine reports
   * both before it goes on to the next step): the engine's `currentStep - 1`, a stroke's
   * last point. Shift constraints and indicator snaps apply to it; a parallel or Fib
   * channel's third point goes onto its channel (`keptThirdPoint`); a position placed with a
   * tap gets its levels; a click on a polyline's first vertex closes it.
   */
  const drawingMoved = ({ overlay, y }: DrawingControllerEvent) => {
    const current = pending;
    if (
      current === null ||
      current.id !== overlay.id ||
      (current.arm.kind !== "drawing" && current.arm.kind !== "glyph")
    ) {
      return;
    }
    const { tool } = current.arm;
    const { points, paneId, currentStep } = overlay;
    const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
    const last = points.length - 1;
    const index =
      rule.kind === "open" && rule.input === "freehand"
        ? last
        : Math.min(Math.max(currentStep - 1, 0), last);
    const point = points[index];
    if (point === undefined) {
      return;
    }
    let next: Partial<Point> = point;
    const constraint = modifiers.get().shift ? shiftConstraintOf(tool) : null;
    const pixels = constraint === null ? null : pixelsOf(points, paneId);
    const constrained =
      constraint === null || pixels === null
        ? null
        : constrainedPoint(constraint, pixels, index);
    if (constrained !== null) {
      const [moved] = pointsAt([constrained], paneId);
      if (moved !== undefined) {
        next = { ...point, ...moved };
      }
    } else {
      const value = snappedValue(point, paneId, y, magnet);
      if (value !== null) {
        next = { ...point, value };
      }
    }
    const start =
      index === 2 ? keptThirdPoint(tool, points, next, paneId) : null;
    if (start !== null) {
      next = start;
    }
    if (next !== point) {
      // The point in progress is the engine's own; an override would finish the drawing.
      points[index] = next;
    }
    if (
      (tool === "longPosition" || tool === "shortPosition") &&
      index === 0 &&
      points.length < 3
    ) {
      placeTappedPosition(tool, points, paneId);
    }
    if (rule.kind === "open" && rule.input === "closing_clicks") {
      void Promise.resolve().then(() =>
        closeOnFirstVertex(current, tool, paneId, points, currentStep)
      );
    }
  };

  const clicked = (event: DrawingControllerEvent) => {
    const { id } = event.overlay;
    // While a tool draws, clicks place its points (a finished drawing is not selected then).
    if (disposed || pending !== null || isOverlayInProgress(event.overlay)) {
      return;
    }
    clicking = true;
    void Promise.resolve().then(() => {
      clicking = false;
    });
    if (armed?.kind === "eraser") {
      erase(id, event);
      return;
    }
    if (!stored.has(id)) {
      return;
    }
    if (modifiers.get().mod) {
      // Ctrl+click adds the drawing to the selection, or takes it out.
      const ids = selectedIds();
      setSelection({
        kind: "stored",
        ids: ids.includes(id)
          ? ids.filter((other) => other !== id)
          : [...ids, id],
      });
    } else {
      setSelection({ kind: "stored", ids: [id] });
    }
    publish();
  };

  const selectedByEngine = ({ overlay }: DrawingControllerEvent) => {
    if (disposed) {
      return;
    }
    engineClicked = overlay.id;
    // A click already chose the selection; this is a selection without one.
    if (
      clicking ||
      armed?.kind === "eraser" ||
      pending !== null ||
      !stored.has(overlay.id) ||
      isSelected(overlay.id)
    ) {
      flagSelection();
      syncEngineLook();
      return;
    }
    setSelection({ kind: "stored", ids: [overlay.id] });
    publish();
  };

  const deselectedByEngine = ({ overlay }: DrawingControllerEvent) => {
    if (disposed) {
      return;
    }
    if (engineClicked === overlay.id) {
      engineClicked = null;
      flagSelection();
      syncEngineLook();
    }
    // The engine deselects the overlay clicked last (only this controller's overlays carry
    // this callback) when a click lands elsewhere: on the chart or on another chart object.
    // That clears the whole selection, which a Ctrl+click or `select` may have made
    // without that overlay. A click on one of these drawings chose the selection already.
    if (clicking || selection === null) {
      return;
    }
    setSelection(null);
    publish();
  };

  const rightClicked = ({
    overlay,
    preventDefault,
  }: DrawingControllerEvent) => {
    // Right-click cancels a drawing in progress (klinecharts removes it) and selects a
    // finished one, which klinecharts would remove otherwise.
    if (isOverlayInProgress(overlay)) {
      return;
    }
    preventDefault?.();
    if (
      armed?.kind === "eraser" ||
      !stored.has(overlay.id) ||
      isSelected(overlay.id)
    ) {
      return;
    }
    setSelection({ kind: "stored", ids: [overlay.id] });
    publish();
  };

  const doubleClicked = ({ overlay }: DrawingControllerEvent) => {
    const drawing = stored.get(overlay.id);
    if (drawing === undefined || armed?.kind === "eraser") {
      return;
    }
    if (drawing.tool === "textNote") {
      editText(drawing.id);
      return;
    }
    settingsRequest = {
      kind: "stored",
      ids: [drawing.id],
      tab: isTextTool(drawing.tool) ? "text" : null,
    };
    publish();
  };

  const overlayRemoved = ({ overlay }: DrawingControllerEvent) => {
    const { id } = overlay;
    if (disposed || quiet.has(id)) {
      return;
    }
    let changed = false;
    if (pending !== null && pending.id === id) {
      pending = null;
      armed = null;
      changed = true;
    }
    if (newNote !== null && newNote.id === id) {
      newNote = null;
      textEdit = null;
      changed = true;
    }
    if (measured === id) {
      measured = null;
      changed = true;
    }
    // The overlay is gone, so it is no longer drawn; the storage is not touched.
    if (drawn.delete(id)) {
      selectedFlags.delete(id);
      changed = true;
    }
    if (unselect([id])) {
      changed = true;
    }
    // The engine still holds it as hovered: drawn again with this id (an undo), it is not
    // under the pointer.
    if (hovered?.id === id) {
      hovered = null;
      staleHover = id;
    }
    if (changed) {
      publish();
    }
  };

  const pressStarted = (event: DrawingControllerEvent) => {
    const { overlay } = event;
    const before = stored.get(overlay.id);
    const paneId = drawn.get(overlay.id)?.paneId;
    if (
      disposed ||
      before === undefined ||
      paneId === undefined ||
      isLocked(before)
    ) {
      press = null;
      return;
    }
    const key = event.figure?.key;
    const handle = handleNameOf(key);
    const pointIndex = handle === null ? pointIndexOfFigureKey(key) : null;
    const held = modifiers.get();
    const clone = held.mod && handle === null && pointIndex === null;
    const others =
      clone || !isSelected(overlay.id)
        ? []
        : selectedIds().flatMap((id) => {
            const other = stored.get(id);
            return other !== undefined &&
              id !== overlay.id &&
              drawn.get(id)?.paneId === paneId &&
              !isLocked(other)
              ? [other]
              : [];
          });
    const mode =
      pointIndex === null
        ? magnet
        : effectiveMagnet(magnet, settings.magnetChoice, held.mod);
    if (mode !== magnet) {
      chart.overrideOverlay({ id: overlay.id, mode });
    }
    press = {
      id: overlay.id,
      paneId,
      before,
      pixels: pixelsOf(overlayPoints(before), paneId),
      handle,
      pointIndex,
      clone,
      others,
      moved: new Map(),
      mode,
      edited: null,
    };
    if (!clone && !isSelected(overlay.id)) {
      setSelection({ kind: "stored", ids: [overlay.id] });
      publish();
    }
  };

  const pressMoving = (event: DrawingControllerEvent) => {
    const current = press;
    const { overlay, x, y } = event;
    if (disposed || current === null || current.id !== overlay.id) {
      return;
    }
    const { before, paneId } = current;
    const tool = before.tool;

    if (current.handle !== null) {
      if (current.pixels === null || x === undefined || y === undefined) {
        return;
      }
      // A size or rotation handle changes properties: the drawing stays where it is.
      const edited = drawingAfterHandleDrag(
        before,
        current.handle,
        current.pixels,
        { x, y }
      );
      if (edited !== null) {
        current.edited = edited;
        override({
          id: overlay.id,
          points: overlayPoints(before),
          extendData: overlayData(edited),
        });
        return;
      }
      const pixels = pointsAfterHandleDrag(
        tool,
        current.handle,
        current.pixels,
        { x, y }
      );
      if (pixels !== null) {
        chart.overrideOverlay({
          id: overlay.id,
          points: pointsAt(pixels, paneId),
        });
      }
      return;
    }

    const held = modifiers.get();
    if (current.pointIndex !== null) {
      const index = current.pointIndex;
      // Ctrl pressed or released while the point moves turns the magnet the other way.
      const mode = effectiveMagnet(magnet, settings.magnetChoice, held.mod);
      if (mode !== current.mode) {
        current.mode = mode;
        chart.overrideOverlay({ id: overlay.id, mode });
      }
      const points = [...overlay.points];
      const point = points[index];
      if (point === undefined) {
        return;
      }
      let next: Partial<Point> = point;
      const constraint = held.shift ? shiftConstraintOf(tool) : null;
      const pixels = constraint === null ? null : pixelsOf(points, paneId);
      const constrained =
        constraint === null || pixels === null
          ? null
          : constrainedPoint(constraint, pixels, index);
      if (constrained !== null) {
        const [moved] = pointsAt([constrained], paneId);
        if (moved !== undefined) {
          next = { ...point, ...moved };
        }
      } else {
        const value = snappedValue(point, paneId, y, mode);
        if (value !== null) {
          next = { ...point, value };
        }
      }
      points[index] = next;
      // A parallel or Fib channel's third point stays on its channel (`keptThirdPoint`): its
      // line passes the pointer when that point moves, else the point the press started
      // with, so a base line point's drag moves the lines as before.
      const through = index === 2 ? next : before.points[2];
      const start =
        through === undefined
          ? null
          : keptThirdPoint(tool, points, through, paneId);
      if (start !== null) {
        points[2] = start;
      }
      if (next !== point || start !== null) {
        chart.overrideOverlay({ id: overlay.id, points });
      }
      return;
    }

    // The body moves: Shift keeps the move horizontal or vertical; the others follow.
    let points: Array<Partial<Point>> = [...overlay.points];
    if (held.shift && current.pixels !== null) {
      const pixels = pixelsOf(points, paneId);
      if (pixels !== null) {
        points = pointsAt(straightMove(current.pixels, pixels), paneId);
        chart.overrideOverlay({ id: overlay.id, points });
      }
    }
    moveOthers(current, points);
  };

  /** The other selected drawings move by the bars and the price the pressed one moved. */
  const moveOthers = (
    current: Press,
    points: ReadonlyArray<Partial<Point>>
  ) => {
    const [from] = current.before.points;
    const [to] = points;
    const bar = barMs();
    if (
      current.others.length === 0 ||
      to?.timestamp === undefined ||
      to.value === undefined ||
      bar === null
    ) {
      return;
    }
    const times = barTimes();
    const bars =
      barIndexOf(to.timestamp, times, bar) -
      barIndexOf(from.timestamp, times, bar);
    const value = to.value - from.value;
    current.others.forEach((other) => {
      const moved = drawingAtPoints(
        other,
        other.points.map((point) => ({
          timestamp: shiftTimestampByBars(point.timestamp, bars, times, bar),
          value: point.value + value,
        }))
      );
      if (moved !== null) {
        current.moved.set(other.id, moved);
        chart.overrideOverlay({ id: other.id, points: overlayPoints(moved) });
      }
    });
  };

  const pressEnded = ({ overlay }: DrawingControllerEvent) => {
    const current = press !== null && press.id === overlay.id ? press : null;
    press = null;
    const before = current?.before ?? stored.get(overlay.id);
    if (disposed || before === undefined) {
      return;
    }
    if (current !== null && current.mode !== magnet) {
      chart.overrideOverlay({ id: overlay.id, mode: magnet });
    }
    const edited = current?.edited ?? null;
    if (edited !== null) {
      // A size or rotation drag: one Style entry.
      if (sameDrawing(before, edited)) {
        override(overlayUpdate(before));
        return;
      }
      const after = { ...edited, updatedAt: now() };
      putDrawings([after]);
      record("style", [before], [after]);
      return;
    }
    const points = fitted(before.tool, overlay.points);
    // A click without a move also ends a press: nothing to save then.
    if (
      sameDrawingPoints(before.points, points) &&
      (current?.moved.size ?? 0) === 0
    ) {
      return;
    }
    const moved = drawingAtPoints(before, points);
    if (moved === null) {
      override(overlayUpdate(before));
      current?.others.forEach((other) => override(overlayUpdate(other)));
      return;
    }
    if (current !== null && current.clone) {
      // Ctrl+drag: the drawing stays and a copy takes the new place.
      override(overlayUpdate(before));
      addWithHistory("clone", [
        {
          ...moved,
          id: createId(),
          zIndex: topZIndex() + 1,
          locked: false,
          updatedAt: now(),
        },
      ]);
      return;
    }
    const others = current === null ? [] : current.others;
    const after = [
      { ...moved, updatedAt: now() },
      ...others.flatMap((other) => {
        const next = current?.moved.get(other.id);
        return next === undefined ? [] : [{ ...next, updatedAt: now() }];
      }),
    ];
    const touched = [
      before,
      ...others.filter(({ id }) => current?.moved.has(id)),
    ];
    putDrawings(after);
    record("move", touched, after);
  };

  /** The eraser on a drawing: removes it, or with Ctrl erases the touched part of a stroke. */
  const erase = (id: string, { x, y }: DrawingControllerEvent) => {
    const drawing = stored.get(id);
    const paneId = drawn.get(id)?.paneId;
    if (drawing === undefined || paneId === undefined) {
      return;
    }
    if (
      modifiers.get().mod &&
      partiallyErasable(drawing.tool) &&
      x !== undefined &&
      y !== undefined
    ) {
      const pixels = pixelsOf(overlayPoints(drawing), paneId);
      const pieces =
        pixels === null ? null : erasedPieces(pixels, { x, y }, ERASER_RADIUS);
      if (pieces === null) {
        return;
      }
      if (pieces.length > 0) {
        const first = topZIndex();
        const parts = pieces.flatMap((piece, index) => {
          const kept = piece.flatMap((at) => {
            const point = drawing.points[at];
            return point === undefined ? [] : [point];
          });
          const part = drawingAtPoints(drawing, kept);
          return part === null
            ? []
            : [
                {
                  ...part,
                  id: index === 0 ? drawing.id : createId(),
                  zIndex: index === 0 ? drawing.zIndex : first + index,
                  updatedAt: now(),
                },
              ];
        });
        putDrawings(parts);
        record("erase", [drawing], parts);
        return;
      }
    }
    removeWithHistory("erase", [id]);
  };

  /** Callbacks of the saved drawings and of the drawing tools' overlays. */
  const callbacks: DrawingControllerCallbacks = {
    onDrawing: drawingMoved,
    onDrawEnd: drawEnded,
    onClick: clicked,
    onDoubleClick: doubleClicked,
    onRightClick: rightClicked,
    onPressedMoveStart: pressStarted,
    onPressedMoving: pressMoving,
    onPressedMoveEnd: pressEnded,
    // The hover shows on the overlay too (`extendData.hovered`: a note's text).
    onMouseEnter: ({ overlay }) => {
      hovered = { kind: "stored", id: overlay.id };
      reflag(overlay.id);
      syncEngineLook();
    },
    // The engine sends no enter for the drawing it still holds as hovered (`staleHover`): a
    // move on it is the pointer coming back onto it.
    onMouseMove: ({ overlay }) => {
      if (staleHover === overlay.id) {
        staleHover = null;
        hovered = { kind: "stored", id: overlay.id };
        reflag(overlay.id);
        syncEngineLook();
      }
    },
    onMouseLeave: ({ overlay }) => {
      if (hovered?.id === overlay.id) {
        hovered = null;
        reflag(overlay.id);
        syncEngineLook();
      }
      // The engine's hover moved off a drawing the pointer was not on: its template's figures
      // are back.
      if (staleHover === overlay.id) {
        staleHover = null;
        syncEngineLook();
      }
    },
    onSelected: selectedByEngine,
    onDeselected: deselectedByEngine,
    onRemoved: overlayRemoved,
  };

  /** Callbacks of the measure and zoom overlays. */
  const toolCallbacks: DrawingControllerCallbacks = {
    onDrawEnd: drawEnded,
    onRemoved: overlayRemoved,
  };

  // --- text notes ------------------------------------------------------------------------------

  const editText = (id: string) => {
    const drawing = stored.get(id);
    if (drawing !== undefined && drawing.tool === "textNote") {
      textEdit = {
        id,
        text: normalizeNoteText(drawing.properties.text.content),
        isNew: false,
      };
      publish();
    }
  };

  const withNoteText = (drawing: Drawing, text: string): Drawing | null =>
    drawing.tool === "textNote"
      ? {
          ...drawing,
          properties: {
            ...drawing.properties,
            text: { ...drawing.properties.text, content: text },
          },
        }
      : null;

  // --- loading ---------------------------------------------------------------------------------

  const apply = (loaded: readonly Drawing[]) => {
    const { create, update, remove } = diffDrawings(stored, loaded);
    const recreated = new Set(create.map(({ id }) => id));
    const gone = remove.filter((id) => !recreated.has(id));
    gone.forEach((id) => {
      stored.delete(id);
      if (drawn.has(id)) {
        chart.removeOverlay({ id });
        drawn.delete(id);
      }
    });
    [...create, ...update].forEach((drawing) => {
      stored.set(drawing.id, drawing);
      draw(drawing);
    });
    // The removed drawings, and the ones another chart hid.
    unhoverUnseen();
    unselectUnseen();
    publish();
  };

  const load = () => {
    loadGeneration += 1;
    const generation = loadGeneration;
    Promise.resolve()
      .then(() => storage.load(symbolKey))
      .then(
        (loaded) => {
          // A later load, another symbol or another chart wins over this one.
          if (!disposed && generation === loadGeneration) {
            apply(loaded);
          }
        },
        (reason: Error | string) => report("load", reason)
      );
  };

  // Drawings are restored once the chart has bars, so their timestamps resolve.
  const restoreWhenReady = () => {
    if (disposed || restored || chart.getDataList().length === 0) {
      return;
    }
    restored = true;
    chart.unsubscribeAction("onVisibleRangeChange", restoreWhenReady);
    load();
  };

  if (drawingsEnabled) {
    chart.subscribeAction("onVisibleRangeChange", restoreWhenReady);
    restoreWhenReady();
    unsubscribeStorage =
      storage.subscribe?.(symbolKey, () => {
        if (restored) {
          load();
        }
      }) ?? null;
  }

  if (transients !== null) {
    // A transient drawing that goes away leaves the selection.
    unsubscribeTransients = transients.subscribe(() => {
      if (
        selection?.kind === "transient" &&
        transients.get(selection.id) === null
      ) {
        setSelection(null);
        publish();
      }
    });
  }

  // --- the controller ----------------------------------------------------------------------

  const selectTransient = (id: string) => {
    if (
      disposed ||
      (transients?.get(id) ?? null) === null ||
      armed?.kind === "eraser"
    ) {
      return;
    }
    setSelection({ kind: "transient", id });
    publish();
  };

  return {
    getState: () => state,

    armTool: arm,

    disarm: () => {
      if (disposed) {
        return;
      }
      disarmNow();
      clearMeasure();
      publish();
    },

    deselect: () => {
      if (selection !== null) {
        setSelection(null);
        publish();
      }
    },

    select: (ids) => {
      setSelection({
        kind: "stored",
        ids: ids.filter((id) => drawn.has(id)),
      });
      publish();
    },

    selectTransient,

    transientCallbacks: (id) => ({
      onClick: () => {
        clicking = true;
        void Promise.resolve().then(() => {
          clicking = false;
        });
        selectTransient(id);
      },
      onSelected: () => {
        if (!clicking) {
          selectTransient(id);
        }
      },
      onDeselected: deselectedByEngine,
      onRightClick: ({ overlay, preventDefault }) => {
        if (!isOverlayInProgress(overlay)) {
          preventDefault?.();
          selectTransient(id);
        }
      },
      onMouseEnter: () => {
        hovered = { kind: "transient", id };
      },
      onMouseLeave: () => {
        if (hovered?.id === id) {
          hovered = null;
        }
      },
      onRemoved: () => {
        if (hovered?.id === id) {
          hovered = null;
        }
        if (unselect([id])) {
          publish();
        }
      },
    }),

    getHovered: () => hovered,

    drawing: (id) => stored.get(id) ?? null,

    setLocked: (ids, locked) => {
      change(locked ? "lock" : "unlock", ids, (drawing) => ({
        ...drawing,
        locked,
      }));
    },

    setHidden: (ids, hidden) => {
      change(hidden ? "hide" : "show", ids, (drawing) => ({
        ...drawing,
        hidden,
      }));
    },

    setGroup: (ids, group) => {
      change(group === null ? "ungroup" : "group", ids, (drawing) => ({
        ...drawing,
        group,
      }));
    },

    reorder: (ids, order) => {
      const list = onChart().sort((left, right) => left.zIndex - right.zIndex);
      const moving = new Set(ids.filter((id) => drawn.has(id)));
      if (moving.size === 0) {
        return;
      }
      let next = [...list];
      switch (order) {
        case "front":
          next = [
            ...next.filter(({ id }) => !moving.has(id)),
            ...next.filter(({ id }) => moving.has(id)),
          ];
          break;
        case "back":
          next = [
            ...next.filter(({ id }) => moving.has(id)),
            ...next.filter(({ id }) => !moving.has(id)),
          ];
          break;
        case "forward":
          for (let index = next.length - 2; index >= 0; index -= 1) {
            const here = next[index];
            const above = next[index + 1];
            if (
              here !== undefined &&
              above !== undefined &&
              moving.has(here.id) &&
              !moving.has(above.id)
            ) {
              next[index] = above;
              next[index + 1] = here;
            }
          }
          break;
        case "backward":
          for (let index = 1; index < next.length; index += 1) {
            const here = next[index];
            const below = next[index - 1];
            if (
              here !== undefined &&
              below !== undefined &&
              moving.has(here.id) &&
              !moving.has(below.id)
            ) {
              next[index] = below;
              next[index - 1] = here;
            }
          }
          break;
      }
      // The drawings keep the visual order values they had, given out in the new order.
      const levels = list.map(({ zIndex }) => zIndex);
      const zIndexOf = new Map(
        next.map((drawing, index) => [
          drawing.id,
          levels[index] ?? drawing.zIndex,
        ])
      );
      change(
        "reorder",
        next.map(({ id }) => id),
        (drawing) => ({
          ...drawing,
          zIndex: zIndexOf.get(drawing.id) ?? drawing.zIndex,
        })
      );
    },

    setSync: (ids, choice) => {
      const sync = drawingSyncFor(choice, target);
      change("sync", ids, (drawing) => ({ ...drawing, sync }));
    },

    setIntervalVisibility: (ids, visibility) => {
      change("visibility", ids, (drawing) => ({ ...drawing, visibility }));
    },

    replaceDrawings: (command, drawings) => {
      const byId = new Map(drawings.map((drawing) => [drawing.id, drawing]));
      change(
        command,
        [...byId.keys()],
        (drawing) => byId.get(drawing.id) ?? null
      );
    },

    previewDrawings: (drawings) => {
      if (drawings === null) {
        [...previewed].forEach((id) => {
          previewed.delete(id);
          const drawing = stored.get(id);
          if (drawing !== undefined) {
            draw(drawing);
          }
        });
        return;
      }
      drawings.forEach((drawing) => {
        if (stored.has(drawing.id)) {
          previewed.add(drawing.id);
          draw(drawing);
        }
      });
    },

    cloneDrawings: (ids) => {
      const first = topZIndex() + 1;
      const copies = ids.flatMap((id, index) => {
        const drawing = stored.get(id);
        return drawing === undefined
          ? []
          : [
              {
                ...drawing,
                id: createId(),
                zIndex: first + index,
                locked: false,
                updatedAt: now(),
              },
            ];
      });
      addWithHistory("clone", copies);
    },

    addDrawings: (drawings) => {
      if (disposed || !drawingsEnabled) {
        return [];
      }
      const first = topZIndex() + 1;
      const sync = drawingSyncFor(settings.newDrawingSync, target);
      const added = drawings.filter(drawingHasContent).map((shape, index) => {
        const drawing: Drawing = {
          ...shape,
          ...newDrawingBase({
            id: createId(),
            zIndex: first + index,
            updatedAt: now(),
            pane: shape.pane ?? { kind: "candle" },
            sync,
          }),
        };
        // What the drawing takes from the chart is part of its creation, as for a placed one.
        return options.completeDrawing?.(drawing) ?? drawing;
      });
      addWithHistory("create", added);
      return added.map(({ id }) => id);
    },

    removeDrawings: (ids) => {
      removeWithHistory("remove", ids);
    },

    removeAllDrawings: () => {
      // Only saved drawings: measure, zoom and the forecast path stay.
      if (pending !== null && IN_PROGRESS_KINDS.has(pending.arm.kind)) {
        chart.removeOverlay({ id: pending.id });
      }
      removeWithHistory(
        "remove",
        removable().map(({ id }) => id)
      );
    },

    removeSelection: () => {
      if (selection === null) {
        return false;
      }
      if (selection.kind === "transient") {
        // Not stored, so no undo entry: its owner removes it.
        transients?.get(selection.id)?.onRemove();
        return true;
      }
      return removeWithHistory("remove", selection.ids);
    },

    copySelection: () => {
      if (clipboard === null || selection?.kind !== "stored") {
        return false;
      }
      const drawings = selection.ids.flatMap((id) => {
        const drawing = stored.get(id);
        return drawing === undefined ? [] : [drawing];
      });
      if (drawings.length === 0) {
        return false;
      }
      clipboard.copyDrawings(drawings);
      return true;
    },

    paste: () => {
      if (disposed) {
        return false;
      }
      const content = clipboard?.read() ?? null;
      if (content === null) {
        options.onNotice?.({
          kind: "failed",
          message: NOTHING_TO_PASTE,
          error: null,
        });
        return false;
      }
      switch (content.kind) {
        case "indicator":
          return options.onPasteIndicator?.(content.indicator) ?? false;
        case "drawings": {
          if (!drawingsEnabled) {
            return false;
          }
          const panes = indicators();
          const pasted = pastedDrawings(content.drawings, {
            createId,
            now: now(),
            firstZIndex: topZIndex() + 1,
            sync: drawingSyncFor(settings.newDrawingSync, target),
            pane: (copied) =>
              drawingPaneId(copied, panes) === null
                ? { kind: "candle" }
                : copied,
          });
          addWithHistory("paste", pasted);
          return pasted.length > 0;
        }
      }
    },

    nudge: (direction) => {
      const bar = barMs();
      if (bar === null && (direction === "left" || direction === "right")) {
        return false;
      }
      const step = { barTimes: barTimes(), barMs: bar ?? 1, tick: tick() };
      return change(
        "move",
        selectedIds().filter((id) => {
          const drawing = stored.get(id);
          return drawing !== undefined && !isLocked(drawing);
        }),
        (drawing) =>
          drawingAtPoints(
            drawing,
            nudgedPoints(drawing.points, direction, step)
          )
      );
    },

    pointerDown: ({ button, shift, mod, x, y }) => {
      if (disposed) {
        return false;
      }
      chartPress =
        button === 0 && !shift && !mod
          ? {
              x,
              y,
              measure: measured,
              free: armed === null && pending === null && hovered === null,
            }
          : null;
      if (button === 1) {
        // Wheel click removes the drawing under the pointer.
        const under = hovered;
        if (under === null) {
          return false;
        }
        if (under.kind === "transient") {
          transients?.get(under.id)?.onRemove();
          return true;
        }
        return removeWithHistory("remove", [under.id]);
      }
      if (
        button === 0 &&
        shift &&
        !mod &&
        armed === null &&
        pending === null &&
        hovered === null
      ) {
        // Shift+click anywhere starts measuring at the click.
        arm({ kind: "measure" });
        return true;
      }
      return false;
    },

    pointerUp: ({ button, x, y }) => {
      const down = chartPress;
      chartPress = null;
      if (
        disposed ||
        down === null ||
        button !== 0 ||
        Math.abs(x - down.x) + Math.abs(y - down.y) >= CLICK_DISTANCE
      ) {
        return false;
      }
      let changed = false;
      if (down.measure !== null && down.measure === measured) {
        changed = clearMeasure();
      }
      // The engine clears a selection it made on such a click; one `select` made it does not
      // know.
      if (
        down.free &&
        hovered === null &&
        armed === null &&
        pending === null &&
        selection !== null
      ) {
        setSelection(null);
        changed = true;
      }
      if (changed) {
        publish();
      }
      return changed;
    },

    editText,

    saveText: (input) => {
      const edit = textEdit;
      if (edit === null) {
        return;
      }
      const text = normalizeNoteText(input);
      if (text === "") {
        return;
      }
      textEdit = null;
      if (edit.isNew) {
        const note = newNote;
        newNote = null;
        const created =
          note === null || note.id !== edit.id ? null : newNoteDrawing(note);
        const drawing = created === null ? null : withNoteText(created, text);
        if (drawing === null) {
          publish();
          return;
        }
        const paneId = drawingPaneId(drawing.pane, indicators());
        if (paneId !== null) {
          drawn.set(drawing.id, {
            paneId,
            template: templateOf(drawing.tool),
          });
        }
        // The click that placed the text made the engine hold it as clicked while it waited
        // for its text, not stored yet, so `selectedByEngine` left it unselected. Stored now,
        // it takes that selection as any placed drawing does: the selected look with its
        // floating toolbar, not the engine's handle alone.
        if (engineClicked === drawing.id) {
          setSelection({ kind: "stored", ids: [drawing.id] });
        }
        putDrawings([drawing]);
        record("create", [], [drawing]);
        return;
      }
      if (
        !change("text", [edit.id], (drawing) => withNoteText(drawing, text))
      ) {
        publish();
      }
    },

    cancelText: () => {
      const edit = textEdit;
      if (edit === null) {
        return;
      }
      textEdit = null;
      if (edit.isNew) {
        newNote = null;
        chart.removeOverlay({ id: edit.id });
      }
      publish();
    },

    requestSettings: (ids, tab = null) => {
      if (ids === undefined && selection?.kind === "transient") {
        settingsRequest = { kind: "transient", id: selection.id };
        publish();
        return;
      }
      const wanted = (ids ?? selectedIds()).filter((id) => stored.has(id));
      if (wanted.length === 0) {
        return;
      }
      // Several drawings share the Visibility tab only.
      settingsRequest = {
        kind: "stored",
        ids: wanted,
        tab: wanted.length > 1 ? "visibility" : tab,
      };
      publish();
    },

    closeSettings: () => {
      if (settingsRequest !== null) {
        settingsRequest = null;
        publish();
      }
    },

    setTableCell: (cell) => {
      tableCell =
        cell === null || stored.get(cell.id)?.tool !== "table" ? null : cell;
      publish();
    },

    moveTableCell: (backwards) => {
      const cell = tableCell;
      const drawing = cell === null ? undefined : stored.get(cell.id);
      if (cell === null || drawing === undefined || drawing.tool !== "table") {
        return false;
      }
      const { rows, columns } = drawing.properties;
      tableCell = {
        id: cell.id,
        ...nextTableCell(rows, columns, cell, backwards),
      };
      publish();
      return true;
    },

    zoomOut: () => {
      const view = views.pop();
      if (view === undefined) {
        return false;
      }
      chart.setBarSpace(view.barSpace);
      chart.scrollToTimestamp(view.timestamp);
      publish();
      return true;
    },

    setMagnet: (mode) => {
      magnet = mode;
      chart.overrideOverlay({ groupId: DRAWINGS_GROUP_ID, mode });
    },

    setSettings: (next) => {
      const previous = settings;
      settings = next;
      if (disposed) {
        return;
      }
      if (previous.visible !== next.visible) {
        revisible();
        unhoverUnseen();
        if (!next.visible) {
          // Hidden drawings cannot be drawn or edited.
          if (
            armed !== null &&
            (armed.kind === "drawing" || armed.kind === "glyph")
          ) {
            disarmNow();
          }
          if (selection?.kind === "stored") {
            setSelection(null);
          }
        }
      }
      if (previous.lockDrawings !== next.lockDrawings) {
        relock();
      }
      publish();
    },

    setTimeframe: (next) => {
      timeframe = next;
      revisible();
      unhoverUnseen();
      if (unselectUnseen()) {
        publish();
      }
    },

    setHideAfter: (next) => {
      hideAfter = next;
      revisible();
      unhoverUnseen();
      if (unselectUnseen()) {
        publish();
      }
    },

    refreshPanes: () => {
      if (disposed) {
        return;
      }
      const panes = indicators();
      stored.forEach((drawing) => {
        if (
          (drawn.get(drawing.id)?.paneId ?? null) !== paneIdOf(drawing, panes)
        ) {
          draw(drawing);
        }
      });
      unhoverUnseen();
      const gone = selectedIds().filter((id) => !drawn.has(id));
      unselect(gone);
      publish();
    },

    reload: () => {
      if (!disposed && restored) {
        load();
      }
    },

    dispose: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      chart.unsubscribeAction("onVisibleRangeChange", restoreWhenReady);
      unsubscribeStorage?.();
      unsubscribeTransients?.();
      const own = [...drawn.keys()];
      if (pending !== null) {
        own.push(pending.id);
      }
      if (newNote !== null) {
        own.push(newNote.id);
      }
      if (measured !== null) {
        own.push(measured);
      }
      own.forEach((id) => chart.removeOverlay({ id }));
      drawn.clear();
      stored.clear();
    },
  };
}
