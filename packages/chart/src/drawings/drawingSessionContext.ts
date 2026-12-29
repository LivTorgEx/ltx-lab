import { createContext, useContext } from "react";

import type { CopiedIndicator } from "../indicators/indicatorOperations";
import type {
  ChartDrawingCursor,
  ChartSettingsDrawings,
  IntervalVisibility,
} from "../types/client/chart";
import type {
  DrawingArm,
  DrawingControllerCallbacks,
  DrawingOrder,
  DrawingSelection,
  DrawingSettingsRequest,
  DrawingSettingsTab,
  DrawingSummary,
  HoveredDrawing,
  NewDrawing,
  RemoveObjectsKind,
  SelectedDrawingView,
  TableCell,
  DrawingHideOption,
  DrawingLockOption,
} from "./drawingController";
import type { DrawingCommand } from "./drawingHistory";
import type { DrawingSyncChoice } from "./drawingSync";
import type { NudgeDirection } from "./constraints";
import type { TransientDrawingRegistry } from "./transientDrawings";
import type {
  Drawing,
  DrawingImageSource,
  DrawingMagnet,
  DrawingTool,
  TextNoteEdit,
} from "./types";

/** Drawing state and actions of one chart (`DrawingSessionProvider`). */
export type DrawingSession = {
  /** The armed tool; `null` is the cursor. */
  armed: DrawingArm | null;
  /**
   * Arms a tool: removes the overlay in progress (any tool), and for drawing tools shows
   * hidden drawings. Drawing, measure and zoom tools start their overlay; the forecast tool
   * starts its own once it sees `{kind: "forecast"}`.
   */
  armTool: (tool: DrawingArm) => void;
  /**
   * Removes the overlay in progress and a finished measure, and clears the armed tool
   * (cursor, Esc). A tool that finished its overlay calls it too.
   */
  disarm: () => void;
  /** Whether the tool's overlay template is registered (its family is drawn). */
  toolAvailable: (tool: DrawingTool) => boolean;
  selection: DrawingSelection | null;
  /** The primary selected drawing; `null` when none (or a transient drawing) is selected. */
  selected: SelectedDrawingView | null;
  select: (ids: readonly string[]) => void;
  /** Selects the transient drawing `id`, as a click on it does (a touch long press). */
  selectTransient: (id: string) => void;
  deselect: () => void;
  /** The drawing under the pointer (wheel click, context menu hit test). */
  getHovered: () => HoveredDrawing | null;
  /** The stored drawing `id` (settings dialog, floating toolbar), or `null`. */
  drawing: (id: string) => Drawing | null;
  /** Saved drawings drawn on the chart. */
  drawingCount: number;
  /** The drawings "Remove drawings" removes now. */
  removableDrawingCount: number;
  /** Stored indicators of the chart ("Remove N indicators"). */
  indicatorCount: number;
  /** The drawings on this chart, top of the visual order first. */
  drawingSummaries: readonly DrawingSummary[];
  /** Saved drawings can be drawn (`features.drawings`). */
  drawingsEnabled: boolean;
  /** Hide/show all drawings (`ChartSettings.drawings.visible`). */
  drawingsVisible: boolean;
  setDrawingsVisible: (visible: boolean) => void;
  /** `ChartSettings.drawings` of the chart. */
  drawingsSettings: ChartSettingsDrawings;
  /** Hide options: chooses and toggles `option` (Ctrl+Alt+H: drawings). */
  toggleHide: (option: DrawingHideOption) => void;
  /** Lock options: chooses and toggles `option`. */
  toggleLock: (option: DrawingLockOption) => void;
  setKeepDrawing: (keep: boolean) => void;
  magnet: DrawingMagnet;
  setMagnet: (magnet: DrawingMagnet) => void;
  /** The Magnets button: off, or on with the chosen magnet. */
  toggleMagnet: () => void;
  /** Weak or Strong magnet of the fly-out: chosen and turned on. */
  setMagnetChoice: (choice: ChartSettingsDrawings["magnetChoice"]) => void;
  setSnapToIndicators: (snap: boolean) => void;
  setAlwaysRemoveLocked: (always: boolean) => void;
  /**
   * The chart's multi-chart layout holds another chart (`drawingSyncAvailable`): the Sync
   * drawings menu is shown.
   */
  syncAvailable: boolean;
  /** Sync drawings: the choice for new drawings, applied to the selected drawings too. */
  setNewDrawingSync: (choice: DrawingSyncChoice) => void;
  /** The pointer of the chart; Demonstration while Alt is held with a drawing tool armed. */
  cursor: ChartDrawingCursor;
  setCursor: (cursor: ChartDrawingCursor) => void;
  setValuesTooltipOnLongPress: (on: boolean) => void;
  /** Locks or unlocks a drawing, or several. */
  setLocked: (ids: string | readonly string[], locked: boolean) => void;
  setHidden: (ids: readonly string[], hidden: boolean) => void;
  reorder: (ids: readonly string[], order: DrawingOrder) => void;
  setSync: (ids: readonly string[], choice: DrawingSyncChoice) => void;
  setIntervalVisibility: (
    ids: readonly string[],
    visibility: IntervalVisibility
  ) => void;
  /**
   * Saves edited drawings in one undo entry labelled by `command`. A drawing keeps its id and
   * may come back as another tool (the pitchforks' Style).
   */
  replaceDrawings: (
    command: DrawingCommand,
    drawings: readonly Drawing[]
  ) => void;
  /** Draws edited drawings without saving (dialog preview); `null` draws the stored ones. */
  previewDrawings: (drawings: readonly Drawing[] | null) => void;
  cloneDrawings: (ids: readonly string[]) => void;
  /**
   * Adds drawings in one "create" undo entry, on top and selected (the Plus menu's "Draw
   * horizontal line"); hidden drawings are shown first, as arming a drawing tool does.
   * Returns the new ids; none while saved drawings are off.
   */
  addDrawings: (drawings: readonly NewDrawing[]) => readonly string[];
  removeDrawings: (ids: readonly string[]) => void;
  removeDrawing: (id: string) => void;
  /** "Remove drawings" (the Remove objects button). */
  removeAllDrawings: () => void;
  /** A Remove objects row, in one undo step. */
  removeObjects: (kind: RemoveObjectsKind) => void;
  /** Delete / Backspace on the selection; a transient drawing calls its `onRemove`. */
  removeSelection: () => boolean;
  /** Ctrl+C; a transient drawing copies nothing. */
  copySelection: () => boolean;
  /** Legend More → Copy: the indicator goes on the chart clipboard. */
  copyIndicator: (indicator: CopiedIndicator) => void;
  /** Ctrl+V: the copied drawings or indicator. */
  paste: () => boolean;
  /** Arrow keys on the selection. */
  nudge: (direction: NudgeDirection) => boolean;
  /** Opens the text dialog of a text note. */
  editText: (id: string) => void;
  textEdit: TextNoteEdit | null;
  saveText: (text: string) => void;
  cancelText: () => void;
  /** What the Settings dialog shows; `null` while it is closed. */
  settingsRequest: DrawingSettingsRequest | null;
  requestSettings: (
    ids?: readonly string[],
    tab?: DrawingSettingsTab | null
  ) => void;
  closeSettings: () => void;
  tableCell: TableCell | null;
  setTableCell: (cell: TableCell | null) => void;
  moveTableCell: (backwards: boolean) => boolean;
  /** The zoom tool zoomed in; `zoomOut` restores the view before. */
  zoomed: boolean;
  zoomOut: () => boolean;
  /** A finished measure is on the chart: Esc (`disarm`) or a further click removes it. */
  measureShown: boolean;
  /** The chart's transient drawings (the Simulation registers its forecast path here). */
  transients: TransientDrawingRegistry;
  /** Callbacks a transient drawing's overlay adds: selection, hover, right-click. */
  transientCallbacks: (id: string) => DrawingControllerCallbacks;
  /**
   * Keeps a picked image of the Image tool: through the drawing storage's `storeImage` (a URL)
   * when it has one, otherwise as a data URL in the drawing. A failure goes to
   * `onDrawingStorageError` and gives `null`.
   */
  storeImage: (image: Blob) => Promise<DrawingImageSource | null>;
};

export const DrawingSessionContext = createContext<DrawingSession | null>(null);

/** The drawing session of the chart; `null` outside a `DrawingSessionProvider`. */
export function useDrawingSession(): DrawingSession | null {
  return useContext(DrawingSessionContext);
}

/**
 * Whether Esc is the drawings' (`useDrawingHotkeys`): it disarms the armed tool, removes a
 * finished measure or clears the selection. Only then does it reach the bar replay's start
 * picking.
 */
export function drawingsTakeEscape(
  session: Pick<DrawingSession, "armed" | "measureShown" | "selection">
): boolean {
  return (
    session.armed !== null || session.measureShown || session.selection !== null
  );
}
