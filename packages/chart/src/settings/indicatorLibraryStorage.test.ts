import assert from "node:assert/strict";
import { test } from "node:test";

import type { DrawingStorageArea } from "../drawings/browserDrawingStorage";
import type { KLineChartNotice } from "../types/client/notice";
import {
  INDICATOR_LIBRARY_KEY,
  INDICATOR_LIBRARY_LOAD_FAILED,
  INDICATOR_LIBRARY_SAVE_FAILED,
  decodeIndicatorLibrary,
  emptyIndicatorLibrary,
  encodeIndicatorLibrary,
  indicatorDefaultsOf,
  loadIndicatorLibrary,
  saveIndicatorLibrary,
  toggleFavoriteIndicator,
  withIndicatorDefaults,
  withIndicatorTemplate,
  withoutIndicatorTemplate,
  withSavedIndicatorDefaults,
  type IndicatorLibrary,
} from "./indicatorLibraryStorage";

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

function namedError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

/** A storage area whose reads or writes throw `error`. */
function failingArea(
  error: Error,
  access: "read" | "write"
): DrawingStorageArea {
  const { area } = memoryArea();
  return {
    ...area,
    getItem: (key) => {
      if (access === "read") {
        throw error;
      }
      return area.getItem(key);
    },
    setItem: (key, value) => {
      if (access === "write") {
        throw error;
      }
      area.setItem(key, value);
    },
  };
}

const LIBRARY: IndicatorLibrary = {
  favorites: ["EMA", "MACD"],
  templates: [
    {
      name: "Trend",
      indicators: [
        {
          id: "EMA_25",
          indicator: { name: "EMA", calcParams: [25] },
          isStack: true,
          paneOptions: { id: "candle_pane" },
        },
        {
          id: "MACD_12_26_9",
          indicator: { name: "MACD", calcParams: [12, 26, 9] },
          isStack: true,
          pin: "right",
        },
      ],
    },
  ],
};

test("encode and decode keep favourites and templates", () => {
  assert.deepEqual(
    decodeIndicatorLibrary(encodeIndicatorLibrary(LIBRARY)),
    LIBRARY
  );
});

test("missing, corrupt or other-version documents decode as an empty library", () => {
  assert.deepEqual(decodeIndicatorLibrary(null), emptyIndicatorLibrary());
  assert.deepEqual(
    decodeIndicatorLibrary("{not json"),
    emptyIndicatorLibrary()
  );
  assert.deepEqual(decodeIndicatorLibrary("[1,2]"), emptyIndicatorLibrary());
  assert.deepEqual(
    decodeIndicatorLibrary(
      JSON.stringify({ schemaVersion: 2, favorites: ["EMA"], templates: [] })
    ),
    emptyIndicatorLibrary()
  );
});

test("decode drops invalid and repeated entries and invalid template indicators", () => {
  const library = decodeIndicatorLibrary(
    JSON.stringify({
      schemaVersion: 1,
      favorites: ["EMA", 3, "", "EMA", "RSI"],
      templates: [
        {
          name: "Trend",
          indicators: [
            {
              id: "EMA_25",
              indicator: { name: "EMA", calcParams: [25] },
              isStack: true,
            },
            { id: "broken", indicator: { calcParams: [1] }, isStack: true },
            {
              id: "bad_params",
              indicator: { name: "MA", calcParams: ["x"] },
              isStack: true,
            },
          ],
        },
        { name: "Trend", indicators: [] },
        { name: "  ", indicators: [] },
        { name: "No list", indicators: "EMA" },
        "not a template",
      ],
    })
  );
  assert.deepEqual(library.favorites, ["EMA", "RSI"]);
  assert.deepEqual(library.templates, [
    {
      name: "Trend",
      indicators: [
        {
          id: "EMA_25",
          indicator: { name: "EMA", calcParams: [25] },
          isStack: true,
        },
      ],
    },
  ]);
});

test("favourites toggle in starring order; templates replace by name", () => {
  const starred = toggleFavoriteIndicator(emptyIndicatorLibrary(), "RSI");
  assert.deepEqual(toggleFavoriteIndicator(starred, "EMA").favorites, [
    "RSI",
    "EMA",
  ]);
  assert.deepEqual(toggleFavoriteIndicator(starred, "RSI").favorites, []);

  const first = withIndicatorTemplate(LIBRARY, {
    name: "Oscillators",
    indicators: [],
  });
  const replaced = withIndicatorTemplate(first, {
    name: "Trend",
    indicators: [],
  });
  assert.deepEqual(
    replaced.templates.map((template) => [
      template.name,
      template.indicators.length,
    ]),
    [
      ["Trend", 0],
      ["Oscillators", 0],
    ]
  );
  assert.deepEqual(
    withoutIndicatorTemplate(replaced, "Trend").templates.map((t) => t.name),
    ["Oscillators"]
  );
});

test("a saved library loads back and the other charts are told", () => {
  const { area, items } = memoryArea();
  const told: (string | null)[] = [];
  assert.equal(
    saveIndicatorLibrary(area, LIBRARY, "chart-1", {
      notify: (sourceId) => told.push(sourceId),
    }),
    true
  );
  assert.ok(items.has(INDICATOR_LIBRARY_KEY));
  assert.deepEqual(told, ["chart-1"]);
  assert.deepEqual(loadIndicatorLibrary(area), LIBRARY);
});

test("a blocked read (security error) gives an empty library and a notice", () => {
  const notices: KLineChartNotice[] = [];
  const library = loadIndicatorLibrary(
    failingArea(
      namedError("SecurityError", "The operation is insecure."),
      "read"
    ),
    { onNotice: (notice) => notices.push(notice) }
  );
  assert.deepEqual(library, emptyIndicatorLibrary());
  assert.deepEqual(notices, [
    {
      kind: "failed",
      message: INDICATOR_LIBRARY_LOAD_FAILED,
      error: "The operation is insecure.",
    },
  ]);
});

test("a full storage keeps the stored library, says so and tells nobody", () => {
  const { area, items } = memoryArea();
  saveIndicatorLibrary(area, LIBRARY, null, { notify: () => undefined });
  const stored = items.get(INDICATOR_LIBRARY_KEY);
  const full: DrawingStorageArea = {
    ...area,
    setItem: () => {
      throw namedError("QuotaExceededError", "quota exceeded");
    },
  };
  const notices: KLineChartNotice[] = [];
  const told: (string | null)[] = [];
  const saved = saveIndicatorLibrary(full, emptyIndicatorLibrary(), "chart-1", {
    onNotice: (notice) => notices.push(notice),
    notify: (sourceId) => told.push(sourceId),
  });
  assert.equal(saved, false);
  assert.equal(items.get(INDICATOR_LIBRARY_KEY), stored);
  assert.deepEqual(told, []);
  assert.deepEqual(notices, [
    {
      kind: "failed",
      message: `${INDICATOR_LIBRARY_SAVE_FAILED}: browser storage is full`,
      error: "quota exceeded",
    },
  ]);
});

test("a blocked write is reported without the quota text", () => {
  const notices: KLineChartNotice[] = [];
  const saved = saveIndicatorLibrary(
    failingArea(namedError("SecurityError", "denied"), "write"),
    LIBRARY,
    null,
    { onNotice: (notice) => notices.push(notice), notify: () => undefined }
  );
  assert.equal(saved, false);
  assert.deepEqual(notices, [
    { kind: "failed", message: INDICATOR_LIBRARY_SAVE_FAILED, error: "denied" },
  ]);
});

const RED_LINE = {
  color: { kind: "palette", hex: "#ff0000", opacity: 1 },
  width: 2,
  lineStyle: "dashed",
  visible: true,
} as const;

test("saved defaults are kept by template name and a later save replaces them", () => {
  const first = withIndicatorDefaults(LIBRARY, "BOLL", {
    calcParams: [20, 2],
  });
  const saved = withIndicatorDefaults(first, "BOLL", {
    calcParams: [30, 2.5],
    style: { up: RED_LINE },
  });
  const library = decodeIndicatorLibrary(encodeIndicatorLibrary(saved));
  assert.deepEqual(indicatorDefaultsOf(library, "BOLL"), {
    calcParams: [30, 2.5],
    style: { up: RED_LINE },
  });
  assert.equal(indicatorDefaultsOf(library, "MACD"), null);
  assert.deepEqual(library.favorites, LIBRARY.favorites);
  assert.deepEqual(library.templates, LIBRARY.templates);
});

test("invalid saved defaults are dropped", () => {
  const library = decodeIndicatorLibrary(
    JSON.stringify({
      schemaVersion: 1,
      favorites: [],
      templates: [],
      defaults: {
        BOLL: { calcParams: [20, "x"] },
        MACD: "fast",
        EMA: { calcParams: [9], style: { ema1: { color: "red" } } },
        "": { calcParams: [1] },
      },
    })
  );
  assert.deepEqual(library.defaults, { EMA: { calcParams: [9] } });
});

test("a new indicator takes the saved defaults of its template", () => {
  const library = withIndicatorDefaults(emptyIndicatorLibrary(), "BOLL", {
    calcParams: [30, 2.5],
    style: { up: RED_LINE },
  });
  assert.deepEqual(
    withSavedIndicatorDefaults(library, {
      indicator: { name: "BOLL", calcParams: [20, 2] },
      placement: { kind: "candle" },
    }),
    {
      indicator: { name: "BOLL", calcParams: [30, 2.5] },
      placement: { kind: "candle" },
      style: { up: RED_LINE },
    }
  );
  const macd = {
    indicator: { name: "MACD" },
    placement: { kind: "new" },
  } as const;
  assert.equal(withSavedIndicatorDefaults(library, macd), macd);
});
