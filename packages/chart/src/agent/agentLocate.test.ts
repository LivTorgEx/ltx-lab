import assert from "node:assert/strict";
import { test } from "node:test";

import {
  agentLocate,
  agentTargetPlace,
  type AgentLocateContext,
  type AgentScreenBox,
  type AgentShownDrawing,
} from "./agentLocate";
import type { ChartControlId } from "./chartCommandTypes";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 1);

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/** The price pane at (100, 50), 400 × 300; an indicator pane under it; a pane not laid out. */
const PANES = new Map<string, AgentScreenBox>([
  ["candle_pane", { left: 100, top: 50, width: 400, height: 300 }],
  ["rsi_pane", { left: 100, top: 360, width: 400, height: 100 }],
  ["hidden_pane", { left: 100, top: 460, width: 400, height: 0 }],
]);

/**
 * A chart whose panes place a point 10 px right per minute from T0 and 10 px up per price unit
 * from the pane's bottom (price 30 is the top of a 300 px pane).
 */
function chart(
  drawings: ReadonlyMap<string, AgentShownDrawing> = new Map(),
  controls: ReadonlyMap<ChartControlId, AgentScreenBox> = new Map()
): AgentLocateContext {
  return {
    paneBox: (paneId) => PANES.get(paneId) ?? null,
    pixels: (points, paneId) =>
      PANES.has(paneId)
        ? points.map(({ timestamp, value }) => ({
            x: ((timestamp - T0) / MINUTE) * 10,
            y: 300 - value * 10,
          }))
        : null,
    shownDrawing: (id) => drawings.get(id) ?? null,
    controlBox: (id) => controls.get(id) ?? null,
  };
}

test("a point of the price pane is its pixel on the screen, while it is in the pane", () => {
  const context = chart();

  assert.deepEqual(
    agentLocate(context, {
      kind: "point",
      time: iso(T0 + 10 * MINUTE),
      price: 15,
    }),
    { left: 200, top: 200, width: 0, height: 0 }
  );
  // Right of the pane's drawing area, above it, or not a time or a price: not shown.
  assert.equal(
    agentLocate(context, {
      kind: "point",
      time: iso(T0 + 50 * MINUTE),
      price: 15,
    }),
    null
  );
  assert.equal(
    agentLocate(context, { kind: "point", time: iso(T0), price: 31 }),
    null
  );
  assert.equal(
    agentLocate(context, { kind: "point", time: "soon", price: 15 }),
    null
  );
  assert.equal(
    agentLocate(context, { kind: "point", time: iso(T0), price: Number.NaN }),
    null
  );
});

test("a drawing is the box of its points, cut to its pane, on the pane it is drawn on", () => {
  const context = chart(
    new Map<string, AgentShownDrawing>([
      [
        "trend",
        {
          tool: "path",
          paneId: "candle_pane",
          points: [
            { timestamp: T0 + 5 * MINUTE, value: 20 },
            { timestamp: T0 + 20 * MINUTE, value: 10 },
          ],
        },
      ],
      [
        "future",
        {
          tool: "path",
          paneId: "candle_pane",
          points: [
            { timestamp: T0 + 30 * MINUTE, value: 25 },
            { timestamp: T0 + 60 * MINUTE, value: 5 },
          ],
        },
      ],
      [
        "gone",
        {
          tool: "path",
          paneId: "candle_pane",
          points: [
            { timestamp: T0 + 45 * MINUTE, value: 25 },
            { timestamp: T0 + 50 * MINUTE, value: 5 },
          ],
        },
      ],
      [
        "rsi",
        {
          tool: "path",
          paneId: "rsi_pane",
          points: [
            { timestamp: T0, value: 30 },
            { timestamp: T0 + 10 * MINUTE, value: 29 },
          ],
        },
      ],
      [
        "folded",
        {
          tool: "path",
          paneId: "hidden_pane",
          points: [{ timestamp: T0, value: 1 }],
        },
      ],
    ])
  );

  assert.deepEqual(agentLocate(context, { kind: "drawing", id: "trend" }), {
    left: 150,
    top: 150,
    width: 150,
    height: 100,
  });
  // A point past the pane's right edge: the box ends at the edge.
  assert.deepEqual(agentLocate(context, { kind: "drawing", id: "future" }), {
    left: 400,
    top: 100,
    width: 100,
    height: 200,
  });
  assert.equal(agentLocate(context, { kind: "drawing", id: "gone" }), null);
  assert.deepEqual(agentLocate(context, { kind: "drawing", id: "rsi" }), {
    left: 100,
    top: 360,
    width: 100,
    height: 10,
  });
  // A pane with no room, and a drawing the chart does not draw now.
  assert.equal(agentLocate(context, { kind: "drawing", id: "folded" }), null);
  assert.equal(agentLocate(context, { kind: "drawing", id: "hidden" }), null);
});

test("a control is its element's box while it is mounted and laid out", () => {
  const context = chart(
    new Map(),
    new Map<ChartControlId, AgentScreenBox>([
      ["forecast.button", { left: 120, top: 380, width: 80, height: 24 }],
      ["toolbar.trend", { left: 0, top: 0, width: 0, height: 0 }],
    ])
  );

  assert.deepEqual(
    agentLocate(context, { kind: "control", id: "forecast.button" }),
    { left: 120, top: 380, width: 80, height: 24 }
  );
  assert.equal(
    agentLocate(context, { kind: "control", id: "toolbar.trend" }),
    null
  );
  assert.equal(
    agentLocate(context, { kind: "control", id: "forecast.clear" }),
    null
  );
});

test("a line through one point shows where its line crosses the pane", () => {
  /** A line tool's drawing through one point. */
  const line = (
    tool: AgentShownDrawing["tool"],
    minute: number,
    value: number
  ): AgentShownDrawing => ({
    tool,
    paneId: "candle_pane",
    points: [{ timestamp: T0 + minute * MINUTE, value }],
  });
  const context = chart(
    new Map<string, AgentShownDrawing>([
      // Its point 38 h left of the view, as a level drawn on another interval long ago.
      ["old_ray", line("horizontalRay", -2290, 20)],
      ["ray", line("horizontalRay", 10, 20)],
      ["future_ray", line("horizontalRay", 60, 20)],
      ["high_ray", line("horizontalRay", -2290, 40)],
      ["line", line("horizontalLine", 60, 5)],
      ["vertical", line("verticalLine", 30, 90)],
      ["old_vertical", line("verticalLine", -10, 15)],
      ["cross", line("crossLine", -10, 15)],
    ])
  );
  const at = (id: string) => agentLocate(context, { kind: "drawing", id });

  // The ray crosses the whole pane from its left edge; the one in view stays at its point.
  assert.deepEqual(at("old_ray"), { left: 100, top: 150, width: 0, height: 0 });
  assert.deepEqual(at("ray"), { left: 200, top: 150, width: 0, height: 0 });
  // Its point right of the view, or its price above the pane: not shown.
  assert.equal(at("future_ray"), null);
  assert.equal(at("high_ray"), null);
  // A horizontal line crosses the pane at every time, a vertical line at every price.
  assert.deepEqual(at("line"), { left: 500, top: 300, width: 0, height: 0 });
  assert.deepEqual(at("vertical"), { left: 400, top: 50, width: 0, height: 0 });
  assert.equal(at("old_vertical"), null);
  // A crossline whose point is left of the view shows its horizontal line.
  assert.deepEqual(at("cross"), { left: 100, top: 200, width: 0, height: 0 });
});

test("a target whose times show keeps the view's time and shows the prices that do not", () => {
  const context = chart(
    new Map<string, AgentShownDrawing>([
      [
        "forecast",
        {
          tool: "path",
          paneId: "candle_pane",
          points: [
            { timestamp: T0 + 60 * MINUTE, value: 25 },
            { timestamp: T0 + 90 * MINUTE, value: 5 },
            { timestamp: T0 + 45 * MINUTE, value: 12 },
          ],
        },
      ],
      [
        "below",
        {
          tool: "callout",
          paneId: "candle_pane",
          points: [
            { timestamp: T0 + 20 * MINUTE, value: -12 },
            { timestamp: T0 + 10 * MINUTE, value: -4 },
          ],
        },
      ],
      [
        "shown",
        {
          tool: "trendLine",
          paneId: "candle_pane",
          points: [
            { timestamp: T0 + 5 * MINUTE, value: 20 },
            { timestamp: T0 + 20 * MINUTE, value: 10 },
          ],
        },
      ],
      [
        "old_ray",
        {
          tool: "horizontalRay",
          paneId: "candle_pane",
          points: [{ timestamp: T0 - 2290 * MINUTE, value: 45 }],
        },
      ],
      [
        "future_ray",
        {
          tool: "horizontalRay",
          paneId: "candle_pane",
          points: [{ timestamp: T0 + 60 * MINUTE, value: 45 }],
        },
      ],
      [
        "vertical",
        {
          tool: "verticalLine",
          paneId: "candle_pane",
          points: [{ timestamp: T0 + 70 * MINUTE, value: 90 }],
        },
      ],
      [
        "rsi",
        {
          tool: "trendLine",
          paneId: "rsi_pane",
          points: [
            { timestamp: T0, value: 50 },
            { timestamp: T0 + 10 * MINUTE, value: 70 },
          ],
        },
      ],
      ["empty", { tool: "path", paneId: "candle_pane", points: [] }],
    ]),
    new Map<ChartControlId, AgentScreenBox>([
      ["forecast.button", { left: 120, top: 380, width: 80, height: 24 }],
    ])
  );
  const place = (id: string) =>
    agentTargetPlace(context, { kind: "drawing", id });

  // Off view in time (right of the pane): the view fits its first to its last point.
  assert.deepEqual(place("forecast"), {
    span: { from: T0 + 45 * MINUTE, to: T0 + 90 * MINUTE },
    prices: { from: 5, to: 25 },
  });
  // Below the pane in view in time: the time stays, the price axis shows its anchor and label.
  assert.equal(agentLocate(context, { kind: "drawing", id: "below" }), null);
  assert.deepEqual(place("below"), {
    span: null,
    prices: { from: -12, to: -4 },
  });
  // Shown: nothing moves.
  assert.deepEqual(place("shown"), { span: null, prices: null });
  // A ray whose point is long before the view keeps the time, above the pane it needs its price.
  assert.deepEqual(place("old_ray"), {
    span: null,
    prices: { from: 45, to: 45 },
  });
  assert.deepEqual(place("future_ray"), {
    span: { from: T0 + 60 * MINUTE, to: T0 + 60 * MINUTE },
    prices: { from: 45, to: 45 },
  });
  // A vertical line needs its time only; a drawing on another pane moves in time only.
  assert.deepEqual(place("vertical"), {
    span: { from: T0 + 70 * MINUTE, to: T0 + 70 * MINUTE },
    prices: null,
  });
  assert.deepEqual(place("rsi"), { span: null, prices: null });
  // A point out of view in time and price.
  assert.deepEqual(
    agentTargetPlace(context, {
      kind: "point",
      time: iso(T0 + 90 * MINUTE),
      price: 60,
    }),
    {
      span: { from: T0 + 90 * MINUTE, to: T0 + 90 * MINUTE },
      prices: { from: 60, to: 60 },
    }
  );
  // A control, a drawing the chart does not draw now (hidden) or without points, and a point
  // it cannot place have none.
  assert.equal(
    agentTargetPlace(context, { kind: "control", id: "forecast.button" }),
    null
  );
  assert.equal(place("hidden"), null);
  assert.equal(place("empty"), null);
  assert.equal(
    agentTargetPlace(context, { kind: "point", time: "soon", price: 15 }),
    null
  );
  assert.equal(
    agentTargetPlace(context, {
      kind: "point",
      time: iso(T0),
      price: Number.NaN,
    }),
    null
  );
});
