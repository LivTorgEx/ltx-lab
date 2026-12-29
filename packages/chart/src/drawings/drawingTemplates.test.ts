import assert from "node:assert/strict";
import { test } from "node:test";

import { paletteColor } from "../display/chartColor";
import type { DrawingStorageError } from "../types/client/notice";
import type { DrawingStorageArea } from "./browserDrawingStorage";
import {
  DRAWING_TEMPLATES_KEY,
  applyDrawingTemplate,
  createBrowserDrawingTemplateStorage,
  decodeDrawingTemplates,
  drawingTemplateOf,
  encodeDrawingTemplates,
} from "./drawingTemplates";
import { newDrawing, newDrawingBase } from "./serialize";
import type { ChartDrawingTemplate, Drawing } from "./types";

function memoryArea() {
  const items = new Map<string, string>();
  const area: DrawingStorageArea = {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
  return { area, items };
}

function textDrawing(content: string): Drawing {
  const drawing = newDrawing(
    newDrawingBase({ id: "text", zIndex: 0, updatedAt: 1 }),
    "callout",
    [
      { timestamp: 60_000, value: 1 },
      { timestamp: 120_000, value: 2 },
    ]
  );
  assert.ok(drawing?.tool === "callout");
  return {
    ...drawing,
    properties: {
      ...drawing.properties,
      text: {
        ...drawing.properties.text,
        content,
        style: { ...drawing.properties.text.style, size: 20, bold: true },
      },
      background: { visible: true, color: paletteColor("#a855f7", 0.4) },
    },
  };
}

function template(
  id: string,
  name: string,
  drawing: Drawing
): ChartDrawingTemplate {
  const made = drawingTemplateOf(drawing, id, name);
  assert.ok(made !== null);
  return made;
}

test("a template keeps the drawing's style but not its text", () => {
  const made = template("t1", "Purple callout", textDrawing("Entry zone"));

  assert.equal(made.tool, "callout");
  assert.ok(made.tool === "callout");
  assert.equal(made.properties.text.content, "");
  assert.equal(made.properties.text.style.size, 20);
  assert.equal(made.properties.text.style.bold, true);
  assert.deepEqual(made.properties.background, {
    visible: true,
    color: paletteColor("#a855f7", 0.4),
  });
});

test("applying a template changes the style and keeps the drawing's own text", () => {
  const styled = template("t1", "Purple callout", textDrawing("Template text"));
  const target = textDrawing("My note");
  assert.ok(target.tool === "callout");
  const plain: Drawing = {
    ...target,
    properties: {
      ...target.properties,
      background: { visible: false, color: paletteColor("#22c55e") },
      text: {
        ...target.properties.text,
        style: { ...target.properties.text.style, size: 11, bold: false },
      },
    },
  };

  const applied = applyDrawingTemplate(plain, styled);
  assert.ok(applied?.tool === "callout");
  assert.equal(applied.properties.text.content, "My note");
  assert.equal(applied.properties.text.style.size, 20);
  assert.deepEqual(applied.properties.background, {
    visible: true,
    color: paletteColor("#a855f7", 0.4),
  });
  assert.deepEqual(applied.points, plain.points);
  assert.equal(applied.id, plain.id);
});

test("a template of another tool is not applied", () => {
  const styled = template("t1", "Purple callout", textDrawing("x"));
  const line = newDrawing(
    newDrawingBase({ id: "line", zIndex: 0, updatedAt: 1 }),
    "trendLine",
    [
      { timestamp: 60_000, value: 1 },
      { timestamp: 120_000, value: 2 },
    ]
  );
  assert.ok(line !== null);

  assert.equal(applyDrawingTemplate(line, styled), null);
});

test("templates are listed per tool, replaced by id and removed", async () => {
  const { area, items } = memoryArea();
  const storage = createBrowserDrawingTemplateStorage(area);
  const first = template("t1", "Purple", textDrawing("a"));
  const second = template("t2", "Big", textDrawing("b"));
  const line = newDrawing(
    newDrawingBase({ id: "line", zIndex: 0, updatedAt: 1 }),
    "trendLine",
    [
      { timestamp: 60_000, value: 1 },
      { timestamp: 120_000, value: 2 },
    ]
  );
  assert.ok(line !== null);
  const lineTemplate = template("t3", "Thin", line);

  await storage.save(first);
  await storage.save(lineTemplate);
  await storage.save(second);
  await storage.save({ ...first, name: "Violet" });

  assert.deepEqual(
    (await storage.load("callout")).map(({ id, name }) => [id, name]),
    [
      ["t1", "Violet"],
      ["t2", "Big"],
    ]
  );
  assert.deepEqual(await storage.load("trendLine"), [lineTemplate]);

  await storage.remove("t1");
  await storage.remove("t2");
  await storage.remove("t3");
  assert.equal(items.has(DRAWING_TEMPLATES_KEY), false);
});

test("corrupt JSON gives no templates; invalid ones are dropped", () => {
  const valid = template("t1", "Purple", textDrawing("a"));

  assert.deepEqual(decodeDrawingTemplates("{corrupt"), []);
  assert.deepEqual(decodeDrawingTemplates(null), []);
  assert.deepEqual(
    decodeDrawingTemplates(JSON.stringify({ schemaVersion: 2, templates: [] })),
    []
  );
  const text = JSON.stringify({
    schemaVersion: 1,
    templates: [
      valid,
      { ...valid, id: "t1", name: "Repeated" },
      { ...valid, id: "unknown", tool: "longCall" },
      { ...valid, id: "unnamed", name: "  " },
      { ...valid, id: "bad", properties: { background: { color: "purple" } } },
      { ...valid, id: "partial", properties: {} },
    ],
  });

  const decoded = decodeDrawingTemplates(text);
  assert.deepEqual(
    decoded.map(({ id }) => id),
    ["t1", "partial"]
  );
  assert.deepEqual(decodeDrawingTemplates(encodeDrawingTemplates([valid])), [
    valid,
  ]);
});

test("a full quota keeps the stored templates and is reported", async () => {
  const { area, items } = memoryArea();
  const errors: DrawingStorageError[] = [];
  const first = template("t1", "Purple", textDrawing("a"));
  await createBrowserDrawingTemplateStorage(area).save(first);
  const before = items.get(DRAWING_TEMPLATES_KEY);
  const storage = createBrowserDrawingTemplateStorage(
    {
      ...area,
      setItem: () => {
        const error = new Error("full");
        error.name = "QuotaExceededError";
        throw error;
      },
    },
    (error) => errors.push(error)
  );

  await storage.save(template("t2", "Big", textDrawing("b")));

  assert.equal(items.get(DRAWING_TEMPLATES_KEY), before);
  assert.equal(errors.length, 1);
  assert.equal(errors[0]?.operation, "templates");
  assert.equal(errors[0]?.quotaExceeded, true);
  assert.deepEqual(await storage.load("callout"), [first]);
});
