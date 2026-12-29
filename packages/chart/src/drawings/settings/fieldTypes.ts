import { storedChartColor } from "../../display/chartColor";
import type { IntervalVisibility } from "../../types/client/chart";
import type { ChartColor } from "../../types/client/color";
import {
  jsonObject,
  type JsonObject,
  type JsonValue,
} from "../../types/client/json";
import type { DrawingStorageError } from "../../types/client/notice";
import {
  drawingStorageError,
  type DrawingStorageAccess,
} from "../browserDrawingStorage";
import type { DrawingSettingsTab } from "../drawingController";
import type { DrawingCommand } from "../drawingHistory";
import { decodeIntervalVisibility } from "../drawingSettings";
import { isTextTool } from "../drawingTools";
import {
  decodeDrawingShape,
  drawingAtPoints,
  drawingBaseOf,
  drawingWithProperties,
  sameDrawingPoints,
} from "../serialize";
import type {
  TransientDrawingKind,
  TransientDrawingRegistration,
} from "../transientDrawings";
import type {
  Drawing,
  DrawingImageSource,
  DrawingLineStyle,
  DrawingStorageExtras,
  DrawingTool,
} from "../types";

// ---------------------------------------------------------------------------------------------
// Field kinds
// ---------------------------------------------------------------------------------------------

/** One step of a field path: an object key, or the index of an item of an array. */
export type DrawingFieldKey = string | number;

/**
 * Where a field's value is in a drawing's properties (or a transient drawing's `fields`): the
 * keys from the top object down, for example `["stroke", "color"]`. A number steps into an
 * array, for example `["inputs", "bands", 0, "enabled"]` (the first band of an Anchored VWAP).
 */
export type DrawingFieldPath = readonly [string, ...DrawingFieldKey[]];

/** A choice of a `choice` or `group_choice` field. */
export type DrawingFieldOption = { value: string | number; label: string };

/** A tool a `tool` field switches the drawing to, and its name in the select. */
export type DrawingToolOption = { value: DrawingTool; label: string };

type DrawingFieldBase = {
  path: DrawingFieldPath;
  label: string;
  /** Heading of the section the field is in; consecutive fields of one section share it. */
  section?: string;
  /** A boolean value: the control is disabled while it is off. */
  enabledBy?: DrawingFieldPath;
};

/** A number; `nullable` makes an empty input `null` (no limit). */
export type DrawingNumberField = DrawingFieldBase & {
  kind: "number";
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  /** Shown after the input ("%", "bars"). */
  unit?: string;
  nullable?: boolean;
};

/**
 * One field of a drawing's Settings dialog or floating toolbar. The kinds are generic, so the
 * dialog and the toolbar hold no code of a tool:
 * - `number`, `text`, `multiline_text`, `choice` (a select), `group_choice` (buttons), `color`
 *   (`ChartColor`), `toggle` (a checkbox);
 * - `seed`: a uint32 typed as digits, committed on blur or Enter;
 * - `opacity`: a number from 0 (transparent) to 1, shown in percent as the other opacities
 *   (the kit `Slider` from 0 to 100 % with its typed value, as a level fill's opacity);
 * - `stroke`: a `DrawingStroke` (`shape: "stroke"`), a line that can be hidden
 *   (`DrawingToggledStroke`, `"toggled"`) or the width and style of the level lines
 *   (`DrawingLevelsStroke`, `"width_style"`);
 * - `fill`: a `DrawingFill` (`shape: "color"`) or a `DrawingLevelFill` (`"opacity"`);
 * - `text_style`: a `DrawingTextStyle` (colour, size, bold, italic);
 * - `levels`: `DrawingLevel[]` (`shape: "coeff"`) or `DrawingRatioLevel[]` (`"ratio"`);
 * - `cells`: the cells of a table (`string[][]`);
 * - `visibility`: an `IntervalVisibility` (the Visibility tab rows);
 * - `font_size`: a font size (px), picked from the drawing font sizes (`DrawingFontSizeMenu`);
 * - `image`: a `DrawingImageSource` (`{kind, value}`) from a picked file (`storeDrawingImage`);
 * - `tool`: the drawing's tool among tools that share its properties (the pitchforks' Style).
 *   A choice switches the edited drawing's tool in place (`drawingWithTool`: same
 *   id, points and properties); the dialog's Ok saves it through `replaceDrawings` as one
 *   undo step. The tool is not a property, so its `path` only names the field; it shows where
 *   the host passes the drawing's tool (the Settings dialog).
 * - `point_price`: the price of the drawing's point `point` (0 is the first), for example a
 *   long position's entry, profit level and stop level. A typed price moves that point to it
 *   (`drawingWithPointPrice`: its time unchanged), shown on the chart at once like the
 *   Coordinates tab; Ok saves it as one undo step. The price is not a property, so its `path`
 *   only names the field; it shows where the host passes the drawing's points (the Settings
 *   dialog's Inputs tab), rounded to the chart's price precision. The field's label also
 *   names the point's row of the Coordinates tab (`drawingPointNames`).
 */
export type DrawingField =
  | DrawingNumberField
  | (DrawingFieldBase & { kind: "text"; maxLength?: number })
  | (DrawingFieldBase & { kind: "multiline_text"; maxLength?: number })
  | (DrawingFieldBase & { kind: "seed" })
  | (DrawingFieldBase & { kind: "opacity" })
  | (DrawingFieldBase & {
      kind: "choice";
      options: readonly DrawingFieldOption[];
    })
  | (DrawingFieldBase & {
      kind: "group_choice";
      options: readonly DrawingFieldOption[];
    })
  | (DrawingFieldBase & { kind: "color" })
  | (DrawingFieldBase & { kind: "toggle" })
  | (DrawingFieldBase & {
      kind: "stroke";
      shape: "stroke" | "toggled" | "width_style";
    })
  | (DrawingFieldBase & { kind: "fill"; shape: "color" | "opacity" })
  | (DrawingFieldBase & { kind: "text_style" })
  | (DrawingFieldBase & { kind: "levels"; shape: "coeff" | "ratio" })
  | (DrawingFieldBase & { kind: "cells" })
  | (DrawingFieldBase & { kind: "visibility" })
  | (DrawingFieldBase & { kind: "font_size" })
  | (DrawingFieldBase & { kind: "image" })
  | (DrawingFieldBase & {
      kind: "tool";
      options: readonly DrawingToolOption[];
    })
  | (DrawingFieldBase & { kind: "point_price"; point: number });

/**
 * A control of the floating toolbar. `path` is where its value is: a `ChartColor` (line, text
 * and icon colours), a `DrawingFill` (fill), a number (font size, line width) or a line style.
 * `field` shows a field of the dialog in the toolbar (a transient drawing's Volatility).
 */
export type DrawingToolbarItem =
  | { kind: "template" }
  | { kind: "line_color"; path: DrawingFieldPath }
  | { kind: "fill"; path: DrawingFieldPath }
  | { kind: "text_color"; path: DrawingFieldPath }
  | { kind: "font_size"; path: DrawingFieldPath }
  | { kind: "line_width"; path: DrawingFieldPath }
  | { kind: "line_style"; path: DrawingFieldPath }
  | { kind: "color"; path: DrawingFieldPath; label: string }
  | { kind: "field"; field: DrawingField };

/** The toolbar controls that several selected drawings share (applied to all that have them). */
export type SharedToolbarItemKind = "line_color" | "line_width" | "line_style";

/**
 * The fields of one tool (or one transient kind): the dialog's Inputs, Style and Text tabs
 * (a tab without fields is not shown) and the floating toolbar's controls before Settings.
 */
export type DrawingFieldTable = {
  inputs: readonly DrawingField[];
  style: readonly DrawingField[];
  /** The Text tab; its first `multiline_text` field is the text a new text drawing asks for. */
  text: readonly DrawingField[];
  toolbar: readonly DrawingToolbarItem[];
};

/** The field tables of the tools (`drawings/settings/fieldTables.ts` builds the chart's). */
export type DrawingFieldTables = {
  stored: (tool: DrawingTool) => DrawingFieldTable | null;
  transient: (kind: TransientDrawingKind) => DrawingFieldTable | null;
};

/** No field tables: the dialog shows Coordinates and Visibility, the toolbar Template. */
export const NO_DRAWING_FIELD_TABLES: DrawingFieldTables = {
  stored: () => null,
  transient: () => null,
};

/** The toolbar of a tool without a field table. */
export const DEFAULT_DRAWING_TOOLBAR: readonly DrawingToolbarItem[] = [
  { kind: "template" },
];

/** Consecutive fields of one section, under its heading (`null`: no heading). */
export type DrawingFieldSection = {
  heading: string | null;
  fields: readonly DrawingField[];
};

/** The fields grouped by their `section`, in their order. */
export function drawingFieldSections(
  fields: readonly DrawingField[]
): DrawingFieldSection[] {
  const sections: { heading: string | null; fields: DrawingField[] }[] = [];
  fields.forEach((field) => {
    const heading = field.section ?? null;
    const last = sections[sections.length - 1];
    if (last !== undefined && last.heading === heading) {
      last.fields.push(field);
    } else {
      sections.push({ heading, fields: [field] });
    }
  });
  return sections;
}

/** The Text tab's text field (a new text drawing asks for it), or `null`. */
export function drawingContentField(
  table: DrawingFieldTable | null
): DrawingField | null {
  return table?.text.find((field) => field.kind === "multiline_text") ?? null;
}

/**
 * The names of the Coordinates rows of a drawing with `count` points: the label of the
 * Inputs tab's `point_price` field of each point (a long position's "Entry price", "Profit
 * level" and "Stop level"), else "#1", "#2", ….
 */
export function drawingPointNames(
  table: DrawingFieldTable | null,
  count: number
): string[] {
  return Array.from({ length: count }, (_, index) => {
    const named = table?.inputs.find(
      (field) => field.kind === "point_price" && field.point === index
    );
    return named?.label ?? `#${index + 1}`;
  });
}

/** The fields of one tab of the Settings dialog. */
type TabFields = {
  tab: DrawingSettingsTab;
  fields: readonly DrawingField[];
};

/**
 * The Settings tab a placed `tool` drawing opens on, where its content is entered
 * (the Annotation tools open their dialog when placed); `null` opens none. A text tool opens on
 * its Text tab when its table has one; a drawing whose table has an image field (the Image)
 * opens on the tab of that field, where its file is picked.
 */
export function placedDrawingSettingsTab(
  tool: DrawingTool,
  table: DrawingFieldTable | null
): DrawingSettingsTab | null {
  if (table === null) {
    return null;
  }
  if (isTextTool(tool)) {
    return table.text.length > 0 ? "text" : null;
  }
  const tabs: readonly TabFields[] = [
    { tab: "inputs", fields: table.inputs },
    { tab: "style", fields: table.style },
    { tab: "text", fields: table.text },
  ];
  const picker = tabs.find(({ fields }) =>
    fields.some((field) => field.kind === "image")
  );
  return picker?.tab ?? null;
}

// ---------------------------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------------------------

/** The item at `key` of `value`: an object's key, or an array's index. */
function itemAt(
  value: JsonValue | undefined,
  key: DrawingFieldKey
): JsonValue | undefined {
  if (typeof key === "number") {
    return Array.isArray(value) ? value[key] : undefined;
  }
  return jsonObject(value)?.[key];
}

/**
 * The value at `path`, or `undefined` when a key on the way is missing (a number key reads an
 * array's item).
 */
export function fieldValue(
  values: JsonObject,
  path: readonly DrawingFieldKey[]
): JsonValue | undefined {
  let current: JsonValue | undefined = values;
  for (const key of path) {
    current = itemAt(current, key);
    if (current === undefined) {
      return undefined;
    }
  }
  return current;
}

/**
 * `current` with `value` at `keys`, or `undefined` when a number key has no item to set (an
 * index past the end of the array, which would leave a gap).
 */
function withValueAt(
  current: JsonValue | undefined,
  keys: readonly DrawingFieldKey[],
  value: JsonValue
): JsonValue | undefined {
  const [key, ...rest] = keys;
  if (key === undefined) {
    return value;
  }
  if (typeof key === "number") {
    const items = Array.isArray(current) ? current : [];
    if (!Number.isInteger(key) || key < 0 || key > items.length) {
      return undefined;
    }
    const item = withValueAt(items[key], rest, value);
    if (item === undefined) {
      return undefined;
    }
    const next = [...items];
    next[key] = item;
    return next;
  }
  const object = jsonObject(current) ?? {};
  const child = withValueAt(object[key], rest, value);
  return child === undefined ? undefined : { ...object, [key]: child };
}

/**
 * `values` with `value` at `path`. Missing objects on the way are added; a number key copies
 * the array and sets its item (an index past the end changes nothing). `values` itself is
 * never changed.
 */
export function withFieldValue(
  values: JsonObject,
  path: DrawingFieldPath,
  value: JsonValue
): JsonObject {
  const [key, ...rest] = path;
  const child = withValueAt(values[key], rest, value);
  return child === undefined ? values : { ...values, [key]: child };
}

export function fieldNumber(
  values: JsonObject,
  path: readonly DrawingFieldKey[]
): number | null {
  const value = fieldValue(values, path);
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function fieldText(
  values: JsonObject,
  path: readonly DrawingFieldKey[]
): string | null {
  const value = fieldValue(values, path);
  return typeof value === "string" ? value : null;
}

export function fieldFlag(
  values: JsonObject,
  path: readonly DrawingFieldKey[]
): boolean | null {
  const value = fieldValue(values, path);
  return typeof value === "boolean" ? value : null;
}

export function fieldColor(
  values: JsonObject,
  path: readonly DrawingFieldKey[]
): ChartColor | null {
  return storedChartColor(fieldValue(values, path));
}

const LINE_STYLES: readonly DrawingLineStyle[] = ["solid", "dashed", "dotted"];

export function fieldLineStyle(
  values: JsonObject,
  path: readonly DrawingFieldKey[]
): DrawingLineStyle | null {
  const value = fieldValue(values, path);
  return LINE_STYLES.find((style) => style === value) ?? null;
}

/** The interval visibility at `path`; a missing or invalid one shows on every interval. */
export function fieldVisibility(
  values: JsonObject,
  path: readonly DrawingFieldKey[]
): IntervalVisibility {
  return decodeIntervalVisibility(fieldValue(values, path));
}

/** The picked image at `path` (`{kind, value}`), or `null` when there is none. */
export function fieldImage(
  values: JsonObject,
  path: readonly DrawingFieldKey[]
): DrawingImageSource | null {
  const source = jsonObject(fieldValue(values, path));
  const kind = source?.["kind"];
  const value = source?.["value"];
  return (kind === "dataUrl" || kind === "url") &&
    typeof value === "string" &&
    value !== ""
    ? { kind, value }
    : null;
}

/** The objects of the array at `path` (levels), or `[]`. */
export function fieldItems(
  values: JsonObject,
  path: readonly DrawingFieldKey[]
): JsonObject[] {
  const value = fieldValue(values, path);
  return Array.isArray(value)
    ? value.flatMap((item) => {
        const object = jsonObject(item);
        return object === null ? [] : [object];
      })
    : [];
}

/** The rows of text cells at `path` (a table's cells), or `[]`. */
export function fieldCells(
  values: JsonObject,
  path: readonly DrawingFieldKey[]
): string[][] {
  const value = fieldValue(values, path);
  return Array.isArray(value)
    ? value.map((row) =>
        Array.isArray(row)
          ? row.map((cell) => (typeof cell === "string" ? cell : ""))
          : []
      )
    : [];
}

/** The choice of `options` that `values` holds at `path`, or `null`. */
export function fieldOption(
  values: JsonObject,
  path: readonly DrawingFieldKey[],
  options: readonly DrawingFieldOption[]
): DrawingFieldOption | null {
  const value = fieldValue(values, path);
  return options.find((option) => option.value === value) ?? null;
}

/** A typed field input: a value to store, or text that is not one. */
export type FieldInput<Value> =
  | { kind: "value"; value: Value }
  | { kind: "invalid" };

/**
 * The value a number field stores for the typed `text`: limited to the field's range and
 * rounded for whole-number fields; empty is `null` in a `nullable` field.
 */
export function fieldNumberInput(
  field: DrawingNumberField,
  text: string
): FieldInput<number | null> {
  const trimmed = text.trim();
  if (trimmed === "") {
    return field.nullable === true
      ? { kind: "value", value: null }
      : { kind: "invalid" };
  }
  const typed = Number(trimmed);
  if (!Number.isFinite(typed)) {
    return { kind: "invalid" };
  }
  const whole = field.integer === true ? Math.round(typed) : typed;
  const low = field.min ?? Number.NEGATIVE_INFINITY;
  const high = field.max ?? Number.POSITIVE_INFINITY;
  return { kind: "value", value: Math.min(high, Math.max(low, whole)) };
}

/** Largest seed: the seeds are uint32. */
export const MAX_SEED = 4294967295;

/** The seed the typed `text` gives: digits only, at most `MAX_SEED`; `null` otherwise. */
export function parseSeed(text: string): number | null {
  if (!/^\d+$/.test(text)) {
    return null;
  }
  const seed = Number(text);
  return seed <= MAX_SEED ? seed : null;
}

// ---------------------------------------------------------------------------------------------
// Drawings
// ---------------------------------------------------------------------------------------------

/** A drawing's properties as field values. */
export function drawingFieldValues(drawing: Drawing): JsonObject {
  return jsonObject(drawing.properties) ?? {};
}

/** `drawing` with `values` as its properties; `null` when they do not decode. */
export function drawingWithFieldValues(
  drawing: Drawing,
  values: JsonObject
): Drawing | null {
  return drawingWithProperties(drawing, values);
}

/** `drawing` with `value` at `path` of its properties; `null` when that does not decode. */
export function drawingWithValue(
  drawing: Drawing,
  path: DrawingFieldPath,
  value: JsonValue
): Drawing | null {
  return drawingWithFieldValues(
    drawing,
    withFieldValue(drawingFieldValues(drawing), path, value)
  );
}

/**
 * `drawing` with its point `point` at `price` (a `point_price` field): the point keeps its
 * time, the other points and the properties stay. `null` when the drawing has no such point
 * or the price is not finite.
 */
export function drawingWithPointPrice(
  drawing: Drawing,
  point: number,
  price: number
): Drawing | null {
  if (
    !Number.isInteger(point) ||
    point < 0 ||
    point >= drawing.points.length ||
    !Number.isFinite(price)
  ) {
    return null;
  }
  return drawingAtPoints(
    drawing,
    drawing.points.map((entry, index) =>
      index === point ? { timestamp: entry.timestamp, value: price } : entry
    )
  );
}

/**
 * `drawing` switched to `tool` in place (a `tool` field): the same id, points, properties and
 * other fields, so the drawing keeps its look under the other tool. `null` when its points or
 * properties do not fit `tool`.
 */
export function drawingWithTool(
  drawing: Drawing,
  tool: DrawingTool
): Drawing | null {
  if (tool === drawing.tool) {
    return drawing;
  }
  const shape = decodeDrawingShape(tool, drawing.points, drawing.properties);
  return shape === null ? null : { ...drawingBaseOf(drawing), ...shape };
}

// ---------------------------------------------------------------------------------------------
// Images (the Image tool's file)
// ---------------------------------------------------------------------------------------------

/** Where a picked image is kept: the drawing storage's `storeImage`, when it has one. */
export type DrawingImageStorage = Pick<DrawingStorageExtras, "storeImage">;

/** Why a storage call failed, as the storages reject. */
type StorageFailure = Error | string | null | undefined;

/** Error text of a picked file that is not an image. */
export const NOT_AN_IMAGE_ERROR = "The file is not an image";

/**
 * Keeps a picked image of the Image tool: through `storage.storeImage` when the
 * storage has it (`{kind: "url"}`), otherwise as a data URL in the drawing (`{kind: "dataUrl"}`,
 * read by `readDataUrl`). A file that is not an image, or a store or read that fails or gives
 * no address, goes to `report` (operation `image`) and gives `null`; nothing else is told.
 */
export function storeDrawingImage(
  image: Blob,
  storage: DrawingImageStorage,
  readDataUrl: (image: Blob) => Promise<string>,
  report: (error: DrawingStorageError) => void,
  symbolKey: string | null
): Promise<DrawingImageSource | null> {
  const fail = (reason: StorageFailure, access: DrawingStorageAccess) => {
    const error =
      reason instanceof Error
        ? reason
        : typeof reason === "string"
          ? new Error(reason)
          : null;
    report(drawingStorageError("image", symbolKey, error, access));
    return null;
  };
  if (!image.type.startsWith("image/")) {
    return Promise.resolve(fail(NOT_AN_IMAGE_ERROR, "write"));
  }
  if (storage.storeImage !== undefined) {
    return storage.storeImage(image).then(
      (value): DrawingImageSource | null =>
        value === "" ? fail(null, "write") : { kind: "url", value },
      (reason: StorageFailure) => fail(reason, "write")
    );
  }
  return readDataUrl(image).then(
    (value): DrawingImageSource | null =>
      value === "" ? fail(null, "read") : { kind: "dataUrl", value },
    (reason: StorageFailure) => fail(reason, "read")
  );
}

/** The data URL of `image`, read with the browser's `FileReader`. */
export function readImageDataUrl(image: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("The file could not be read"));
      }
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error("The file could not be read"));
    reader.readAsDataURL(image);
  });
}

/** The path of the toolbar control `kind` in a tool's table, or `null` when it has none. */
export function toolbarItemPath(
  table: DrawingFieldTable | null,
  kind: SharedToolbarItemKind
): DrawingFieldPath | null {
  const item = table?.toolbar.find((entry) => entry.kind === kind);
  if (item === undefined) {
    return null;
  }
  switch (item.kind) {
    case "line_color":
    case "line_width":
    case "line_style":
      return item.path;
    default:
      return null;
  }
}

/** A selected drawing with the place of a shared toolbar control in its properties. */
export type DrawingAtPath = { drawing: Drawing; path: DrawingFieldPath };

/** The drawings that have the toolbar control `kind`, with its path. */
export function drawingsWithToolbarItem(
  drawings: readonly Drawing[],
  tables: DrawingFieldTables,
  kind: SharedToolbarItemKind
): DrawingAtPath[] {
  return drawings.flatMap((drawing) => {
    const path = toolbarItemPath(tables.stored(drawing.tool), kind);
    return path === null ? [] : [{ drawing, path }];
  });
}

/** Each drawing with `value` at its path (one toolbar change on several drawings). */
export function drawingsWithValue(
  targets: readonly DrawingAtPath[],
  value: JsonValue
): Drawing[] {
  return targets.flatMap(({ drawing, path }) => {
    const next = drawingWithValue(drawing, path, value);
    return next === null ? [] : [next];
  });
}

// ---------------------------------------------------------------------------------------------
// Transient drawings
// ---------------------------------------------------------------------------------------------

/** The top-level fields that differ between `before` and `after`, with their new values. */
export function changedTopFields(
  before: JsonObject,
  after: JsonObject
): [string, JsonValue][] {
  return Object.entries(after).filter(
    ([key, value]) => JSON.stringify(before[key]) !== JSON.stringify(value)
  );
}

/**
 * Sends the edited `values` of a transient drawing to its owner: one `onFieldChange` per
 * changed field key. The owner re-registers with the new values; nothing is stored or undone.
 */
export function applyTransientFields(
  registration: Pick<TransientDrawingRegistration, "fields" | "onFieldChange">,
  values: JsonObject
): void {
  changedTopFields(registration.fields, values).forEach(([key, value]) =>
    registration.onFieldChange(key, value)
  );
}

// ---------------------------------------------------------------------------------------------
// Settings dialog: preview, Cancel and Ok
// ---------------------------------------------------------------------------------------------

/** The session calls of the Settings dialog (a `DrawingSession` fits it). */
export type DrawingSettingsTarget = {
  previewDrawings: (drawings: readonly Drawing[] | null) => void;
  replaceDrawings: (
    command: DrawingCommand,
    drawings: readonly Drawing[]
  ) => void;
};

function sameJson(left: JsonValue, right: JsonValue): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * The undo command of a dialog edit: "move" when only the points changed, "visibility" when
 * only the intervals did, else "style" (also a switched tool); `null` when nothing changed.
 */
export function drawingSettingsCommand(
  before: Drawing,
  after: Drawing
): DrawingCommand | null {
  const moved = !sameDrawingPoints(before.points, after.points);
  const intervals = !sameJson(before.visibility, after.visibility);
  const styled =
    before.tool !== after.tool ||
    !sameJson(drawingFieldValues(before), drawingFieldValues(after));
  if (styled || (moved && intervals)) {
    return "style";
  }
  if (moved) {
    return "move";
  }
  return intervals ? "visibility" : null;
}

/** Shows the dialog's edited drawings on the chart; nothing is saved. */
export function previewDrawingSettings(
  target: DrawingSettingsTarget,
  drafts: readonly Drawing[]
): void {
  target.previewDrawings(drafts);
}

/** Cancel: the chart shows the stored drawings again; nothing is saved. */
export function cancelDrawingSettings(target: DrawingSettingsTarget): void {
  target.previewDrawings(null);
}

/**
 * Ok: saves the edited drawings that changed as one undo entry, then ends the preview. The
 * command is the one of each changed drawing when they agree, else "style". Returns whether
 * anything was saved.
 */
export function commitDrawingSettings(
  target: DrawingSettingsTarget,
  originals: readonly Drawing[],
  drafts: readonly Drawing[]
): boolean {
  const byId = new Map(originals.map((drawing) => [drawing.id, drawing]));
  const changed: { drawing: Drawing; command: DrawingCommand }[] = [];
  drafts.forEach((drawing) => {
    const original = byId.get(drawing.id);
    const command =
      original === undefined ? null : drawingSettingsCommand(original, drawing);
    if (command !== null) {
      changed.push({ drawing, command });
    }
  });
  const [first] = changed;
  if (first !== undefined) {
    const command = changed.every((entry) => entry.command === first.command)
      ? first.command
      : "style";
    target.replaceDrawings(
      command,
      changed.map(({ drawing }) => drawing)
    );
  }
  target.previewDrawings(null);
  return first !== undefined;
}
