import {
  drawingStorageError,
  type DrawingStorageErrorHandler,
} from "../drawings/browserDrawingStorage";
import { barIndexOf, timestampAtBarIndex } from "../drawings/constraints";
import { drawingWithDefaultStyle } from "../drawings/drawingContextMenuItems";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import type { DrawingCommand } from "../drawings/drawingHistory";
import type { DrawingSession } from "../drawings/drawingSessionContext";
import { DRAWINGS_PANE_ID, drawingPointsFit } from "../drawings/drawingTools";
import { applyDrawingTemplate } from "../drawings/drawingTemplates";
import { drawingPaneId, type PaneIndicator } from "../drawings/paneAnchor";
import {
  drawingAtPoints,
  drawingHasContent,
  drawingShape,
  newDrawingBase,
} from "../drawings/serialize";
import {
  drawingContentField,
  drawingFieldValues,
  drawingWithPointPrice,
  drawingWithTool,
  drawingWithValue,
  fieldValue,
  type DrawingField,
  type DrawingFieldKey,
  type DrawingFieldTable,
  type DrawingFieldTables,
} from "../drawings/settings/fieldTypes";
import type {
  ChartDrawingPoint,
  ChartDrawingTemplate,
  ChartDrawingTemplateStorage,
  Drawing,
  DrawingPane,
  DrawingTool,
} from "../drawings/types";
import { jsonHolds, mergedJson } from "./agentJson";
import { agentTimeMs, commandFailed, commandOk } from "./chartCommandResult";
import type {
  AgentDrawingArrange,
  AgentDrawingEdit,
  AgentDrawingInput,
  AgentDrawingPoint,
  AgentFieldValue,
  ChartCommandError,
  ChartCommandResult,
} from "./chartCommandTypes";

/** The drawing session calls the assistant's drawing commands make (a `DrawingSession`). */
export type AgentDrawingSession = Pick<
  DrawingSession,
  | "drawingsEnabled"
  | "toolAvailable"
  | "drawing"
  | "addDrawings"
  | "replaceDrawings"
  | "removeDrawings"
  | "removeAllDrawings"
  | "removableDrawingCount"
  | "setLocked"
  | "setHidden"
  | "reorder"
  | "setSync"
  | "setIntervalVisibility"
  | "cloneDrawings"
  | "syncAvailable"
>;

/** What the drawing commands read of the chart now. */
export type AgentDrawingContext = {
  /** `null` while the chart has no drawing session. */
  session: AgentDrawingSession | null;
  /** The open times of the chart's bars (ms), oldest first. */
  barTimes: readonly number[];
  /** One bar (ms). */
  barMs: number;
  /** The chart's indicators and their panes (a drawing on an indicator's pane). */
  paneIndicators: readonly PaneIndicator[];
  fieldTables: DrawingFieldTables;
};

type Built =
  { ok: true; drawing: Drawing } | { ok: false; code: ChartCommandError };

function built(drawing: Drawing | null, code: ChartCommandError): Built {
  return drawing === null ? { ok: false, code } : { ok: true, drawing };
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

/**
 * `time` at the open time of its bar, as a placed point snaps to its bar: a time between two
 * bars belongs to the earlier one; before the first or after the last bar, bars of `barMs`
 * continue the data.
 */
export function snappedTime(
  time: number,
  barTimes: readonly number[],
  barMs: number
): number {
  return timestampAtBarIndex(
    Math.floor(barIndexOf(time, barTimes, barMs)),
    barTimes,
    barMs
  );
}

/** The points snapped to their bars; `null` when a time or a price is not a finite number. */
function chartPoints(
  points: readonly AgentDrawingPoint[],
  context: AgentDrawingContext
): ChartDrawingPoint[] | null {
  const converted: ChartDrawingPoint[] = [];
  for (const { time, price } of points) {
    const ms = agentTimeMs(time);
    if (ms === null || !Number.isFinite(price)) {
      return null;
    }
    converted.push({
      timestamp: snappedTime(ms, context.barTimes, context.barMs),
      value: price,
    });
  }
  return converted;
}

function startsWith(
  path: readonly DrawingFieldKey[],
  prefix: readonly DrawingFieldKey[]
): boolean {
  return (
    prefix.length <= path.length &&
    prefix.every((key, index) => path[index] === key)
  );
}

/** The table's field `path` is (or is under), the deepest one when fields nest. */
function fieldAt(
  table: DrawingFieldTable | null,
  path: readonly DrawingFieldKey[]
): DrawingField | null {
  if (table === null) {
    return null;
  }
  const fields = [...table.inputs, ...table.style, ...table.text].filter(
    (field) => startsWith(path, field.path)
  );
  return fields.reduce<DrawingField | null>(
    (deepest, field) =>
      deepest === null || field.path.length > deepest.path.length
        ? field
        : deepest,
    null
  );
}

/**
 * `drawing` with a Settings dialog value, as the dialog sets it: a `tool` field switches the
 * tool, a `point_price` field moves its point's price, a choice takes one of its options, and
 * any other value is merged over the field's value (the parts it does not give stay). `null`
 * when the tool has no such field or the drawing does not keep the given value.
 */
function withAgentField(
  drawing: Drawing,
  table: DrawingFieldTable | null,
  { path, value }: AgentFieldValue
): Drawing | null {
  const field = fieldAt(table, path);
  if (field === null) {
    return null;
  }
  const whole = field.path.length === path.length;
  if (field.kind === "tool") {
    const option = field.options.find((entry) => entry.value === value);
    return whole && option !== undefined
      ? drawingWithTool(drawing, option.value)
      : null;
  }
  if (field.kind === "point_price") {
    return whole && typeof value === "number"
      ? drawingWithPointPrice(drawing, field.point, value)
      : null;
  }
  if (
    whole &&
    (field.kind === "choice" || field.kind === "group_choice") &&
    !field.options.some((entry) => entry.value === value)
  ) {
    return null;
  }
  const merged = mergedJson(
    fieldValue(drawingFieldValues(drawing), path),
    value
  );
  const next = drawingWithValue(drawing, path, merged);
  return next !== null &&
    jsonHolds(fieldValue(drawingFieldValues(next), path), value)
    ? next
    : null;
}

/** `drawing` with its fields and its text (the Text tab's text field). */
function withAgentValues(
  drawing: Drawing,
  fields: readonly AgentFieldValue[],
  text: string | undefined,
  tables: DrawingFieldTables
): Built {
  let next = drawing;
  for (const entry of fields) {
    const changed = withAgentField(next, tables.stored(next.tool), entry);
    if (changed === null) {
      return { ok: false, code: "unknown_field" };
    }
    next = changed;
  }
  if (text !== undefined) {
    const field = drawingContentField(tables.stored(next.tool));
    const changed =
      field === null ? null : drawingWithValue(next, field.path, text);
    if (changed === null) {
      return { ok: false, code: "unknown_field" };
    }
    next = changed;
  }
  return drawingHasContent(next)
    ? { ok: true, drawing: next }
    : { ok: false, code: "empty_content" };
}

function paneFits(pane: DrawingPane, context: AgentDrawingContext): boolean {
  if (pane.kind === "candle") {
    return true;
  }
  const paneId = drawingPaneId(pane, context.paneIndicators);
  return paneId !== null && paneId !== DRAWINGS_PANE_ID;
}

/** A new drawing of `input`, before the session gives it an id, a place and its sync. */
function newAgentDrawing(
  session: AgentDrawingSession,
  input: AgentDrawingInput,
  context: AgentDrawingContext
): Built {
  if (!session.toolAvailable(input.tool)) {
    return { ok: false, code: "not_available" };
  }
  const points = chartPoints(input.points, context);
  if (points === null || !drawingPointsFit(input.tool, points.length)) {
    return { ok: false, code: "invalid_points" };
  }
  const pane = input.pane ?? { kind: "candle" };
  if (!paneFits(pane, context)) {
    return { ok: false, code: "unknown_indicator" };
  }
  const shape = drawingShape(input.tool, points, DRAWING_DEFAULTS);
  if (shape === null) {
    return { ok: false, code: "invalid_points" };
  }
  const drawing: Drawing = {
    ...newDrawingBase({ id: "", zIndex: 0, updatedAt: 0, pane }),
    ...shape,
  };
  return withAgentValues(
    drawing,
    input.fields ?? [],
    input.text,
    context.fieldTables
  );
}

/**
 * Adds the drawings as the Plus menu adds one, all in one "create" undo entry: on top,
 * selected, synced as the chart's new drawings are. Nothing is added when one of them does
 * not fit.
 */
export function agentDraw(
  context: AgentDrawingContext,
  input: readonly AgentDrawingInput[]
): ChartCommandResult<{ ids: readonly string[] }> {
  const { session } = context;
  if (session === null || !session.drawingsEnabled) {
    return commandFailed("drawings_off");
  }
  const drawings: Drawing[] = [];
  for (const entry of input) {
    const next = newAgentDrawing(session, entry, context);
    if (!next.ok) {
      return commandFailed(next.code);
    }
    drawings.push(next.drawing);
  }
  if (drawings.length === 0) {
    return commandOk({ ids: [] });
  }
  const ids = session.addDrawings(drawings);
  return ids.length === 0 ? commandFailed("drawings_off") : commandOk({ ids });
}

/** The undo label of an edit: a move, a text edit, or a change of the drawings. */
function editCommand(input: readonly AgentDrawingEdit[]): DrawingCommand {
  const moves = input.every(
    (edit) =>
      edit.points !== undefined &&
      (edit.fields ?? []).length === 0 &&
      edit.text === undefined
  );
  const texts = input.every(
    (edit) =>
      edit.text !== undefined &&
      edit.points === undefined &&
      (edit.fields ?? []).length === 0
  );
  if (moves) {
    return "move";
  }
  return texts ? "text" : "style";
}

/**
 * Saves the edited drawings as their Settings dialog's Ok does, in one undo entry; each keeps
 * its id. Nothing changes when one of the edits does not fit.
 */
export function agentEdit(
  context: AgentDrawingContext,
  input: readonly AgentDrawingEdit[]
): ChartCommandResult<{ ids: readonly string[] }> {
  const { session } = context;
  if (session === null || !session.drawingsEnabled) {
    return commandFailed("drawings_off");
  }
  const edited = new Map<string, Drawing>();
  for (const edit of input) {
    const stored = edited.get(edit.id) ?? session.drawing(edit.id);
    if (stored === null) {
      return commandFailed("unknown_drawing");
    }
    let next: Drawing = stored;
    if (edit.points !== undefined) {
      const points = chartPoints(edit.points, context);
      const moved =
        points === null || !drawingPointsFit(next.tool, points.length)
          ? null
          : drawingAtPoints(next, points);
      const step = built(moved, "invalid_points");
      if (!step.ok) {
        return commandFailed(step.code);
      }
      next = step.drawing;
    }
    const values = withAgentValues(
      next,
      edit.fields ?? [],
      edit.text,
      context.fieldTables
    );
    if (!values.ok) {
      return commandFailed(values.code);
    }
    edited.set(edit.id, values.drawing);
  }
  const drawings = [...edited.values()];
  if (drawings.length > 0) {
    session.replaceDrawings(editCommand(input), drawings);
  }
  return commandOk({ ids: [...edited.keys()] });
}

/** Whether every id is a stored drawing of the chart. */
function allStored(session: AgentDrawingSession, ids: readonly string[]) {
  return ids.every((id) => session.drawing(id) !== null);
}

/**
 * Removes the drawings (one undo entry); `"all"` is "Remove drawings" of the Remove objects
 * button, which keeps locked drawings by its own rule. `removed` is the count it shows.
 */
export function agentRemove(
  context: AgentDrawingContext,
  ids: readonly string[] | "all"
): ChartCommandResult<{ removed: number }> {
  const { session } = context;
  if (session === null || !session.drawingsEnabled) {
    return commandFailed("drawings_off");
  }
  if (ids === "all") {
    const removed = session.removableDrawingCount;
    session.removeAllDrawings();
    return commandOk({ removed });
  }
  const targets = unique(ids);
  if (!allStored(session, targets)) {
    return commandFailed("unknown_drawing");
  }
  if (targets.length > 0) {
    session.removeDrawings(targets);
  }
  return commandOk({ removed: targets.length });
}

/**
 * The drawings' menu rows: Lock, Hide, Visual order, Sync drawings (only while the layout holds
 * another chart), Visibility on intervals, Clone. A clone returns the cloned drawings' ids.
 */
export function agentArrange(
  context: AgentDrawingContext,
  op: AgentDrawingArrange
): ChartCommandResult<{ ids: readonly string[] }> {
  const { session } = context;
  if (session === null || !session.drawingsEnabled) {
    return commandFailed("drawings_off");
  }
  const ids = unique(op.ids);
  if (!allStored(session, ids)) {
    return commandFailed("unknown_drawing");
  }
  if (op.kind === "sync" && !session.syncAvailable) {
    return commandFailed("not_available");
  }
  if (ids.length === 0) {
    return commandOk({ ids });
  }
  switch (op.kind) {
    case "lock":
      session.setLocked(ids, op.locked);
      break;
    case "hide":
      session.setHidden(ids, op.hidden);
      break;
    case "order":
      session.reorder(ids, op.order);
      break;
    case "sync":
      session.setSync(ids, op.sync);
      break;
    case "intervals":
      session.setIntervalVisibility(ids, op.visibility);
      break;
    case "clone":
      session.cloneDrawings(ids);
      break;
  }
  return commandOk({ ids });
}

/** Where the drawing templates are read (the adapter's, else the browser's). */
export type AgentTemplateStorage = Pick<ChartDrawingTemplateStorage, "load">;

/** The saved templates of `tool`; none when they cannot be read (`onError` hears why). */
function readTemplates(
  storage: AgentTemplateStorage,
  tool: DrawingTool,
  onError: DrawingStorageErrorHandler
): Promise<readonly ChartDrawingTemplate[]> {
  return storage.load(tool).then(
    (templates) => templates,
    (reason: Error | string | null | undefined) => {
      onError(
        drawingStorageError(
          "templates",
          null,
          reason instanceof Error ? reason : null,
          "read"
        )
      );
      return [];
    }
  );
}

/** The names of the saved templates of `tool`; none when they cannot be read. */
export function agentDrawingTemplates(
  storage: AgentTemplateStorage,
  tool: DrawingTool,
  onError: DrawingStorageErrorHandler
): Promise<readonly string[]> {
  return readTemplates(storage, tool, onError).then((templates) =>
    templates.map(({ name }) => name)
  );
}

/**
 * Applies the template `name` of each drawing's tool (`null`: the tool's default style) as the
 * template menu does: the style changes, the content stays, all in one undo entry. A name a
 * drawing's tool has no saved template of is not offered (`not_available`).
 */
export async function agentApplyTemplate(
  read: () => AgentDrawingContext,
  storage: AgentTemplateStorage,
  ids: readonly string[],
  name: string | null,
  onError: DrawingStorageErrorHandler
): Promise<ChartCommandResult<{ ids: readonly string[] }>> {
  const targets = unique(ids);
  const before = read().session;
  if (before === null || !before.drawingsEnabled) {
    return commandFailed("drawings_off");
  }
  if (!allStored(before, targets)) {
    return commandFailed("unknown_drawing");
  }
  const tools = unique(
    targets.flatMap((id) => {
      const drawing = before.drawing(id);
      return drawing === null ? [] : [drawing.tool];
    })
  );
  const templates =
    name === null
      ? []
      : await Promise.all(
          tools.map((tool) =>
            readTemplates(storage, tool, onError).then((list) =>
              list.filter((template) => template.name === name)
            )
          )
        ).then((lists) => lists.flat());
  // The chart may have changed while the templates loaded: the drawings are read again.
  const { session } = read();
  if (session === null || !session.drawingsEnabled) {
    return commandFailed("drawings_off");
  }
  const styled: Drawing[] = [];
  for (const id of targets) {
    const drawing = session.drawing(id);
    if (drawing === null) {
      return commandFailed("unknown_drawing");
    }
    const template = templates.find(({ tool }) => tool === drawing.tool);
    if (name !== null && template === undefined) {
      return commandFailed("not_available");
    }
    const next =
      template === undefined
        ? drawingWithDefaultStyle(drawing)
        : applyDrawingTemplate(drawing, template);
    if (next === null) {
      return commandFailed("unknown_field");
    }
    styled.push(next);
  }
  if (styled.length > 0) {
    session.replaceDrawings("style", styled);
  }
  return commandOk({ ids: targets });
}
