import {
  jsonObject,
  type JsonObject,
  type JsonValue,
} from "../types/client/json";
import {
  drawingStorageError,
  sharedDrawingStorageArea,
  type DrawingStorageArea,
  type DrawingStorageErrorHandler,
} from "./browserDrawingStorage";
import { drawingToolNamed } from "./drawingTools";
import { decodeDrawingTemplate, drawingWithProperties } from "./serialize";
import type {
  ChartDrawingTemplate,
  ChartDrawingTemplateStorage,
  Drawing,
} from "./types";

/** Storage key of the drawing templates (shared by every chart and symbol). */
export const DRAWING_TEMPLATES_KEY = "ltx-chart:drawing-templates";

/** Version of the stored templates document. */
export const DRAWING_TEMPLATES_VERSION = 1;

/**
 * Property paths that hold a drawing's content rather than its style: texts, table cells and
 * size, the picked image, the glyph and the copied bars. A template does not keep them, and
 * applying a template keeps the drawing's own. A path a tool does not have is skipped.
 */
const CONTENT_PATHS: ReadonlyArray<readonly [string, ...string[]]> = [
  ["text", "content"],
  ["label", "content"],
  ["customText", "content"],
  ["rows"],
  ["columns"],
  ["cells"],
  ["source"],
  ["glyph"],
  ["snapshot"],
];

function valueAt(
  item: JsonObject | null,
  [key, ...rest]: readonly [string, ...string[]]
): JsonValue | undefined {
  const value = item?.[key];
  const [next, ...more] = rest;
  return next === undefined
    ? value
    : valueAt(jsonObject(value), [next, ...more]);
}

/** `item` with `value` at `path` (`undefined` removes it); objects on the way are copied. */
function withValueAt(
  item: JsonObject,
  [key, ...rest]: readonly [string, ...string[]],
  value: JsonValue | undefined
): JsonObject {
  const [next, ...more] = rest;
  if (next === undefined) {
    const others = Object.fromEntries(
      Object.entries(item).filter(([name]) => name !== key)
    );
    return value === undefined ? others : { ...others, [key]: value };
  }
  const child = jsonObject(item[key]);
  return child === null
    ? item
    : { ...item, [key]: withValueAt(child, [next, ...more], value) };
}

/** The properties without their content (the template's properties). */
function styleOnly(properties: JsonObject): JsonObject {
  return CONTENT_PATHS.reduce(
    (item, path) => withValueAt(item, path, undefined),
    properties
  );
}

/**
 * A template named `name` of `drawing`'s style: its properties without the content (texts,
 * table cells, the image, the glyph, copied bars), which take the tool's defaults.
 */
export function drawingTemplateOf(
  drawing: Drawing,
  id: string,
  name: string
): ChartDrawingTemplate | null {
  const properties = jsonObject(drawing.properties);
  return properties === null
    ? null
    : decodeDrawingTemplate(id, name, drawing.tool, styleOnly(properties));
}

/**
 * `drawing` with the template's style; it keeps its own content (texts, table cells, image,
 * glyph, copied bars). `null` when the template is of another tool.
 */
export function applyDrawingTemplate(
  drawing: Drawing,
  template: ChartDrawingTemplate
): Drawing | null {
  const properties = jsonObject(template.properties);
  const own = jsonObject(drawing.properties);
  if (template.tool !== drawing.tool || properties === null || own === null) {
    return null;
  }
  const merged = CONTENT_PATHS.reduce(
    (item, path) => withValueAt(item, path, valueAt(own, path)),
    styleOnly(properties)
  );
  return drawingWithProperties(drawing, merged);
}

/**
 * The stored templates (`{schemaVersion: 1, templates: {id, tool, name, properties}[]}`).
 * Invalid templates, unknown tools and repeated ids are dropped; missing properties take the
 * tool's defaults; invalid JSON or another version gives none.
 */
export function decodeDrawingTemplates(
  text: string | null
): ChartDrawingTemplate[] {
  if (text === null) {
    return [];
  }
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const document = jsonObject(parsed);
  const templates = document?.["templates"];
  if (
    document?.["schemaVersion"] !== DRAWING_TEMPLATES_VERSION ||
    !Array.isArray(templates)
  ) {
    return [];
  }
  const decoded: ChartDrawingTemplate[] = [];
  const ids = new Set<string>();
  for (const value of templates) {
    const item = jsonObject(value);
    const id = item?.["id"];
    const name = item?.["name"];
    const tool = drawingToolNamed(item?.["tool"]);
    const properties = jsonObject(item?.["properties"]);
    if (
      typeof id !== "string" ||
      id === "" ||
      ids.has(id) ||
      typeof name !== "string" ||
      name.trim() === "" ||
      tool === undefined ||
      properties === null
    ) {
      continue;
    }
    const template = decodeDrawingTemplate(id, name, tool, properties);
    if (template !== null) {
      ids.add(id);
      decoded.push(template);
    }
  }
  return decoded;
}

export function encodeDrawingTemplates(
  templates: readonly ChartDrawingTemplate[]
): string {
  return JSON.stringify({
    schemaVersion: DRAWING_TEMPLATES_VERSION,
    templates,
  });
}

/**
 * Drawing templates in browser storage (one document for every symbol). A read or write that
 * fails (blocked storage, full quota) goes to `onError` and changes nothing; no method
 * rejects.
 */
export function createBrowserDrawingTemplateStorage(
  area: DrawingStorageArea,
  onError?: DrawingStorageErrorHandler
): ChartDrawingTemplateStorage {
  const report = (error: Error | null, access: "read" | "write") =>
    onError?.(drawingStorageError("templates", null, error, access));

  const read = (): ChartDrawingTemplate[] | null => {
    try {
      return decodeDrawingTemplates(area.getItem(DRAWING_TEMPLATES_KEY));
    } catch (error) {
      report(error instanceof Error ? error : null, "read");
      return null;
    }
  };

  const write = (templates: readonly ChartDrawingTemplate[]) => {
    try {
      if (templates.length === 0) {
        area.removeItem(DRAWING_TEMPLATES_KEY);
      } else {
        area.setItem(DRAWING_TEMPLATES_KEY, encodeDrawingTemplates(templates));
      }
    } catch (error) {
      report(error instanceof Error ? error : null, "write");
    }
  };

  return {
    load: async (tool) =>
      (read() ?? []).filter((template) => template.tool === tool),
    save: async (template) => {
      const templates = read();
      if (templates === null) {
        return;
      }
      const index = templates.findIndex(({ id }) => id === template.id);
      if (index === -1) {
        templates.push(template);
      } else {
        templates[index] = template;
      }
      write(templates);
    },
    remove: async (id) => {
      const templates = read();
      if (templates === null) {
        return;
      }
      const kept = templates.filter((template) => template.id !== id);
      if (kept.length !== templates.length) {
        write(kept);
      }
    },
  };
}

/**
 * The default template storage, used when the adapter's drawing storage has no `templates`:
 * the page's browser storage. Call it in effects and handlers, never during render.
 */
export function browserDrawingTemplateStorage(
  onError?: DrawingStorageErrorHandler
): ChartDrawingTemplateStorage {
  return createBrowserDrawingTemplateStorage(
    sharedDrawingStorageArea(),
    onError
  );
}
