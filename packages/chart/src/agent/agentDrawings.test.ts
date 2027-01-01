import assert from "node:assert/strict";
import { test } from "node:test";

import type { DrawingCommand } from "../drawings/drawingHistory";
import { drawingTemplateOf } from "../drawings/drawingTemplates";
import { drawingHasContent, newDrawingBase } from "../drawings/serialize";
import { DRAWING_FIELD_TABLES } from "../drawings/settings/fieldTables";
import {
  drawingFieldValues,
  fieldValue,
} from "../drawings/settings/fieldTypes";
import type { ChartDrawingTemplate, Drawing } from "../drawings/types";
import {
  agentApplyTemplate,
  agentArrange,
  agentDraw,
  agentEdit,
  agentRemove,
  type AgentDrawingContext,
  type AgentDrawingSession,
} from "./agentDrawings";
import type { AgentDrawingInput } from "./chartCommandTypes";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 1, 0, 0);
/** Ten one-minute bars from T0. */
const BAR_TIMES = Array.from({ length: 10 }, (_, index) => T0 + index * MINUTE);

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

type FakeSession = AgentDrawingSession & {
  stored: Map<string, Drawing>;
  replaced: { command: DrawingCommand; ids: string[] }[];
  synced: string[][];
};

/** A drawing session that keeps its drawings in memory, as the controller adds them. */
function fakeSession(
  options: { enabled?: boolean; syncAvailable?: boolean } = {}
): FakeSession {
  const stored = new Map<string, Drawing>();
  const replaced: FakeSession["replaced"] = [];
  const synced: string[][] = [];
  let next = 0;
  return {
    stored,
    replaced,
    synced,
    drawingsEnabled: options.enabled ?? true,
    syncAvailable: options.syncAvailable ?? false,
    toolAvailable: () => true,
    drawing: (id) => stored.get(id) ?? null,
    get removableDrawingCount() {
      return [...stored.values()].filter(({ locked }) => !locked).length;
    },
    addDrawings: (drawings) =>
      drawings.filter(drawingHasContent).map((shape) => {
        next += 1;
        const drawing: Drawing = {
          ...shape,
          ...newDrawingBase({
            id: `d${next}`,
            zIndex: next,
            updatedAt: 0,
            pane: shape.pane ?? { kind: "candle" },
          }),
        };
        stored.set(drawing.id, drawing);
        return drawing.id;
      }),
    replaceDrawings: (command, drawings) => {
      replaced.push({ command, ids: drawings.map(({ id }) => id) });
      drawings.forEach((drawing) => stored.set(drawing.id, drawing));
    },
    removeDrawings: (ids) => ids.forEach((id) => stored.delete(id)),
    removeAllDrawings: () => {
      [...stored.values()]
        .filter(({ locked }) => !locked)
        .forEach(({ id }) => stored.delete(id));
    },
    setLocked: (ids, locked) => {
      (typeof ids === "string" ? [ids] : ids).forEach((id) => {
        const drawing = stored.get(id);
        if (drawing !== undefined) {
          stored.set(id, { ...drawing, locked });
        }
      });
    },
    setHidden: () => undefined,
    reorder: () => undefined,
    setSync: (ids) => {
      synced.push([...ids]);
    },
    setIntervalVisibility: () => undefined,
    cloneDrawings: () => undefined,
  };
}

function context(
  session: AgentDrawingSession | null,
  paneIndicators: AgentDrawingContext["paneIndicators"] = []
): AgentDrawingContext {
  return {
    session,
    barTimes: BAR_TIMES,
    barMs: MINUTE,
    paneIndicators,
    fieldTables: DRAWING_FIELD_TABLES,
  };
}

function trendLine(
  from: number,
  to: number,
  extra: Partial<AgentDrawingInput> = {}
): AgentDrawingInput {
  return {
    tool: "trendLine",
    points: [
      { time: iso(from), price: 100 },
      { time: iso(to), price: 110 },
    ],
    ...extra,
  };
}

function ids(result: ReturnType<typeof agentDraw>): readonly string[] {
  assert.equal(result.ok, true);
  return result.ok ? result.value.ids : [];
}

test("draw snaps each point to the open time of its bar and returns the new ids", () => {
  const session = fakeSession();
  const result = agentDraw(context(session), [
    trendLine(T0 + 90_000, T0 + 5 * MINUTE + 59_999),
  ]);

  assert.deepEqual(ids(result), ["d1"]);
  assert.deepEqual(session.stored.get("d1")?.points, [
    { timestamp: T0 + MINUTE, value: 100 },
    { timestamp: T0 + 5 * MINUTE, value: 110 },
  ]);
});

test("a point after the last bar snaps to the bars that continue the data", () => {
  const session = fakeSession();
  ids(agentDraw(context(session), [trendLine(T0, T0 + 12 * MINUTE + 30_000)]));

  assert.equal(
    session.stored.get("d1")?.points[1]?.timestamp,
    T0 + 12 * MINUTE
  );
});

test("draw adds nothing when one drawing of the batch does not fit", () => {
  const session = fakeSession();
  const result = agentDraw(context(session), [
    trendLine(T0, T0 + MINUTE),
    { tool: "trendLine", points: [{ time: iso(T0), price: 1 }] },
  ]);

  assert.deepEqual(result, { ok: false, code: "invalid_points" });
  assert.equal(session.stored.size, 0);
});

test("a time that is no date or a price that is no number is refused", () => {
  const session = fakeSession();
  assert.deepEqual(
    agentDraw(context(session), [
      {
        tool: "trendLine",
        points: [
          { time: "yesterday", price: 1 },
          { time: iso(T0), price: 2 },
        ],
      },
    ]),
    { ok: false, code: "invalid_points" }
  );
  assert.deepEqual(
    agentDraw(context(session), [
      {
        tool: "trendLine",
        points: [
          { time: iso(T0), price: Number.NaN },
          { time: iso(T0 + MINUTE), price: 2 },
        ],
      },
    ]),
    { ok: false, code: "invalid_points" }
  );
  assert.equal(session.stored.size, 0);
});

test("without saved drawings nothing is drawn", () => {
  const session = fakeSession({ enabled: false });
  assert.deepEqual(agentDraw(context(session), [trendLine(T0, T0 + MINUTE)]), {
    ok: false,
    code: "drawings_off",
  });
  assert.deepEqual(agentDraw(context(null), [trendLine(T0, T0 + MINUTE)]), {
    ok: false,
    code: "drawings_off",
  });
});

test("a text note needs its text; with one it is drawn with that text", () => {
  const session = fakeSession();
  const note: AgentDrawingInput = {
    tool: "textNote",
    points: [{ time: iso(T0 + 2 * MINUTE), price: 105 }],
  };

  assert.deepEqual(agentDraw(context(session), [note]), {
    ok: false,
    code: "empty_content",
  });
  ids(agentDraw(context(session), [{ ...note, text: "Breakout" }]));
  const drawn = session.stored.get("d1");
  assert.ok(drawn !== undefined);
  assert.equal(
    fieldValue(drawingFieldValues(drawn), ["text", "content"]),
    "Breakout"
  );
});

test("a field takes a part of its value; the other parts stay", () => {
  const session = fakeSession();
  const red = { kind: "palette", hex: "#ff0000", opacity: 1 };
  ids(
    agentDraw(context(session), [
      trendLine(T0, T0 + MINUTE, {
        fields: [
          { path: ["stroke", "color"], value: red },
          { path: ["stroke", "width"], value: 3 },
          { path: ["rightEnd"], value: "arrow" },
        ],
      }),
    ])
  );
  const drawn = session.stored.get("d1");
  assert.ok(drawn !== undefined);
  assert.deepEqual(fieldValue(drawingFieldValues(drawn), ["stroke"]), {
    color: red,
    width: 3,
    style: "solid",
  });
  assert.equal(fieldValue(drawingFieldValues(drawn), ["rightEnd"]), "arrow");
});

test("a field the tool lacks, or a choice it does not offer, is refused", () => {
  const session = fakeSession();
  assert.deepEqual(
    agentDraw(context(session), [
      trendLine(T0, T0 + MINUTE, { fields: [{ path: ["glow"], value: true }] }),
    ]),
    { ok: false, code: "unknown_field" }
  );
  assert.deepEqual(
    agentDraw(context(session), [
      trendLine(T0, T0 + MINUTE, {
        fields: [{ path: ["rightEnd"], value: "rocket" }],
      }),
    ]),
    { ok: false, code: "unknown_field" }
  );
  assert.deepEqual(
    agentDraw(context(session), [
      trendLine(T0, T0 + MINUTE, {
        fields: [{ path: ["stroke", "color"], value: "red" }],
      }),
    ]),
    { ok: false, code: "unknown_field" }
  );
  assert.equal(session.stored.size, 0);
});

test("a drawing on an indicator's pane needs that indicator in a pane of its own", () => {
  const session = fakeSession();
  const onRsi = trendLine(T0, T0 + MINUTE, {
    pane: { kind: "indicator", indicatorId: "rsi_1" },
  });

  assert.deepEqual(agentDraw(context(session), [onRsi]), {
    ok: false,
    code: "unknown_indicator",
  });
  assert.deepEqual(
    agentDraw(context(session, [{ id: "rsi_1", paneId: "candle_pane" }]), [
      onRsi,
    ]),
    { ok: false, code: "unknown_indicator" }
  );
  ids(
    agentDraw(context(session, [{ id: "rsi_1", paneId: "pane_rsi" }]), [onRsi])
  );
  assert.deepEqual(session.stored.get("d1")?.pane, {
    kind: "indicator",
    indicatorId: "rsi_1",
  });
});

test("an edit keeps the drawing's id; moving its points is one Move entry", () => {
  const session = fakeSession();
  ids(agentDraw(context(session), [trendLine(T0, T0 + MINUTE)]));

  const result = agentEdit(context(session), [
    {
      id: "d1",
      points: [
        { time: iso(T0 + 3 * MINUTE + 10_000), price: 90 },
        { time: iso(T0 + 4 * MINUTE), price: 95 },
      ],
    },
  ]);

  assert.deepEqual(result, { ok: true, value: { ids: ["d1"] } });
  assert.deepEqual(session.replaced, [{ command: "move", ids: ["d1"] }]);
  assert.deepEqual(session.stored.get("d1")?.points, [
    { timestamp: T0 + 3 * MINUTE, value: 90 },
    { timestamp: T0 + 4 * MINUTE, value: 95 },
  ]);
});

test("a text edit is a text entry; a mixed edit changes the drawing", () => {
  const session = fakeSession();
  ids(
    agentDraw(context(session), [
      {
        tool: "textNote",
        points: [{ time: iso(T0), price: 1 }],
        text: "First",
      },
    ])
  );

  agentEdit(context(session), [{ id: "d1", text: "Second" }]);
  agentEdit(context(session), [
    {
      id: "d1",
      text: "Third",
      points: [{ time: iso(T0 + MINUTE), price: 2 }],
    },
  ]);

  assert.deepEqual(
    session.replaced.map(({ command }) => command),
    ["text", "style"]
  );
});

test("an edit of a drawing the chart does not have changes nothing", () => {
  const session = fakeSession();
  ids(agentDraw(context(session), [trendLine(T0, T0 + MINUTE)]));

  assert.deepEqual(
    agentEdit(context(session), [
      { id: "d1", fields: [{ path: ["stroke", "width"], value: 4 }] },
      { id: "d9", fields: [{ path: ["stroke", "width"], value: 4 }] },
    ]),
    { ok: false, code: "unknown_drawing" }
  );
  assert.deepEqual(session.replaced, []);
});

test("Remove drawings keeps the locked ones and counts the removed ones", () => {
  const session = fakeSession();
  ids(
    agentDraw(context(session), [
      trendLine(T0, T0 + MINUTE),
      trendLine(T0, T0 + 2 * MINUTE),
    ])
  );
  agentArrange(context(session), { kind: "lock", ids: ["d2"], locked: true });

  assert.deepEqual(agentRemove(context(session), "all"), {
    ok: true,
    value: { removed: 1 },
  });
  assert.deepEqual([...session.stored.keys()], ["d2"]);
});

test("a removal that names a drawing the chart does not have removes nothing", () => {
  const session = fakeSession();
  ids(agentDraw(context(session), [trendLine(T0, T0 + MINUTE)]));

  assert.deepEqual(agentRemove(context(session), ["d1", "d7"]), {
    ok: false,
    code: "unknown_drawing",
  });
  assert.equal(session.stored.size, 1);
});

test("Sync drawings is offered only while the layout holds another chart", () => {
  const alone = fakeSession();
  ids(agentDraw(context(alone), [trendLine(T0, T0 + MINUTE)]));
  assert.deepEqual(
    agentArrange(context(alone), {
      kind: "sync",
      ids: ["d1"],
      sync: "layout",
    }),
    { ok: false, code: "not_available" }
  );

  const inLayout = fakeSession({ syncAvailable: true });
  ids(agentDraw(context(inLayout), [trendLine(T0, T0 + MINUTE)]));
  agentArrange(context(inLayout), {
    kind: "sync",
    ids: ["d1"],
    sync: "layout",
  });
  assert.deepEqual(inLayout.synced, [["d1"]]);
});

test("a saved template restyles the drawings of its tool in one entry", async () => {
  const session = fakeSession();
  const red = { kind: "palette", hex: "#ff0000", opacity: 1 };
  ids(
    agentDraw(context(session), [
      trendLine(T0, T0 + MINUTE, {
        fields: [{ path: ["stroke", "color"], value: red }],
      }),
      trendLine(T0, T0 + 2 * MINUTE),
    ])
  );
  const source = session.stored.get("d1");
  assert.ok(source !== undefined);
  const template = drawingTemplateOf(source, "t1", "Red");
  assert.ok(template !== null);
  const templates: readonly ChartDrawingTemplate[] = [template];
  const storage = { load: () => Promise.resolve(templates) };
  const errors: string[] = [];
  const read = () => context(session);

  assert.deepEqual(
    await agentApplyTemplate(read, storage, ["d2"], "Blue", (error) =>
      errors.push(error.message)
    ),
    { ok: false, code: "not_available" }
  );
  assert.deepEqual(
    await agentApplyTemplate(read, storage, ["d2"], "Red", (error) =>
      errors.push(error.message)
    ),
    { ok: true, value: { ids: ["d2"] } }
  );
  const styled = session.stored.get("d2");
  assert.ok(styled !== undefined);
  assert.deepEqual(
    fieldValue(drawingFieldValues(styled), ["stroke", "color"]),
    red
  );

  await agentApplyTemplate(read, storage, ["d2"], null, () => undefined);
  const restored = session.stored.get("d2");
  assert.ok(restored !== undefined);
  assert.deepEqual(
    fieldValue(drawingFieldValues(restored), ["stroke", "color"]),
    { kind: "theme", token: "primary", opacity: 1 }
  );
  assert.deepEqual(
    session.replaced.map(({ command }) => command),
    ["style", "style"]
  );
  assert.deepEqual(errors, []);
});
