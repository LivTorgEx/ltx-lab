import type { Coordinate } from "klinecharts";

import type { DrawingPrimitive } from "../figures";
import type { CycleProperties, CycleTool } from "../types";
import type { PaneSize } from "./chartPatterns";

/** Most lines or arcs one cycle drawing repeats (a guard for a cycle a few pixels wide). */
const MAX_CYCLES = 2000;

/** A cycle narrower than this (px) is not repeated: only its two anchors are drawn. */
const MIN_CYCLE_WIDTH = 1;

/** Length of one sampled step of an arc or of the sine wave (px). */
const CURVE_STEP = 2;
/** Fewest and most steps of one sampled half circle. */
const MIN_ARC_STEPS = 8;
const MAX_ARC_STEPS = 180;

/**
 * The cycle indexes `k` whose span `[start + k·width, start + (k + 1)·width]` reaches the pane
 * (`0` to `paneWidth`), from the anchors forward.
 */
function cycleRange(
  start: number,
  width: number,
  paneWidth: number
): { first: number; last: number } {
  const first = Math.max(0, Math.floor(-start / width) - 1);
  const last = Math.min(
    first + MAX_CYCLES - 1,
    Math.floor((paneWidth - start) / width)
  );
  return { first, last };
}

/**
 * The x of cyclic lines: from the earlier anchor forward, one cycle (the anchors' distance)
 * apart, as far as the pane reaches. TradingView: the lines repeat "equidistant apart …
 * indefinitely into the future" with "the same amount of space between them as the first two
 * lines" (cyclic lines help). A cycle under a pixel draws its two anchors only.
 */
export function cyclicLineXs(
  a: number,
  b: number,
  paneWidth: number
): number[] {
  const start = Math.min(a, b);
  const width = Math.abs(b - a);
  if (width < MIN_CYCLE_WIDTH) {
    return width === 0 ? [a] : [start, start + width];
  }
  const { first, last } = cycleRange(start, width, paneWidth);
  const xs: number[] = [];
  for (let k = first; k <= last; k += 1) {
    const x = start + k * width;
    if (x >= 0 && x <= paneWidth) {
      xs.push(x);
    }
  }
  return xs;
}

/** One half circle of time cycles: its cycle index, centre (on the anchors' line) and radius. */
export type TimeCycleArc = {
  index: number;
  center: Coordinate;
  radius: number;
};

/**
 * The half circles of time cycles: each cycle's arc rises above the line through the anchors
 * (`a`'s price; the second anchor keeps it), its feet one cycle apart, from the earlier anchor
 * forward across the pane (as TradingView's icon shows; TradingView time cycles help:
 * "projecting this exact time interval forward").
 */
export function timeCycleArcs(
  a: Coordinate,
  b: Coordinate,
  pane: PaneSize
): TimeCycleArc[] {
  const start = Math.min(a.x, b.x);
  const width = Math.abs(b.x - a.x);
  if (width < MIN_CYCLE_WIDTH) {
    return [];
  }
  const { first, last } = cycleRange(start, width, pane.width);
  const arcs: TimeCycleArc[] = [];
  for (let k = first; k <= last; k += 1) {
    const left = start + k * width;
    if (left + width >= 0 && left <= pane.width) {
      arcs.push({
        index: k,
        center: { x: left + width / 2, y: a.y },
        radius: width / 2,
      });
    }
  }
  return arcs;
}

/** Points of the upper half of a circle, from its left foot over the top to its right foot. */
export function halfCirclePoints(
  center: Coordinate,
  radius: number
): Coordinate[] {
  const steps = Math.min(
    MAX_ARC_STEPS,
    Math.max(MIN_ARC_STEPS, Math.ceil((Math.PI * radius) / CURVE_STEP))
  );
  return Array.from({ length: steps + 1 }, (_, step) => {
    const angle = Math.PI + (Math.PI * step) / steps;
    return {
      x: center.x + radius * Math.cos(angle),
      y: center.y + radius * Math.sin(angle),
    };
  });
}

/**
 * The sine line: through `a` and the next opposite extreme `b` (half a period apart, the
 * amplitude half their height difference), across the pane (unverified). A half period
 * under a pixel draws the segment between the anchors.
 */
export function sineLinePoints(
  a: Coordinate,
  b: Coordinate,
  paneWidth: number
): Coordinate[] {
  const half = b.x - a.x;
  const span = Math.abs(half);
  if (span < MIN_CYCLE_WIDTH) {
    return [a, b];
  }
  const step = span / Math.ceil(span / CURVE_STEP);
  const first = Math.floor(-a.x / step);
  const last = Math.ceil((paneWidth - a.x) / step);
  if (last - first > MAX_CYCLES * MAX_ARC_STEPS) {
    return [a, b];
  }
  const middle = (a.y + b.y) / 2;
  const amplitude = (a.y - b.y) / 2;
  const points: Coordinate[] = [];
  for (let i = first; i <= last; i += 1) {
    const x = a.x + i * step;
    points.push({
      x,
      y: middle + amplitude * Math.cos((Math.PI * (x - a.x)) / half),
    });
  }
  return points;
}

/** What a cycle tool draws, from its two anchors (pixels); nothing until both are placed. */
export function cyclePrimitives(
  tool: CycleTool,
  properties: CycleProperties,
  coordinates: readonly Coordinate[],
  pane: PaneSize
): DrawingPrimitive[] {
  const [a, b] = coordinates;
  if (a === undefined || b === undefined) {
    return [];
  }
  switch (tool) {
    case "cyclicLines":
      return cyclicLineXs(a.x, b.x, pane.width).map((x, index) => ({
        kind: "segment",
        key: `line:${index}`,
        from: { x, y: 0 },
        to: { x, y: pane.height },
        stroke: properties.stroke,
        events: true,
      }));
    case "timeCycles": {
      const arcs = timeCycleArcs(a, b, pane).map((arc) => ({
        arc,
        points: halfCirclePoints(arc.center, arc.radius),
      }));
      const fills: DrawingPrimitive[] = properties.fill.visible
        ? arcs.map(({ arc, points }) => ({
            kind: "polygon",
            key: `fill:${arc.index}`,
            points,
            fill: properties.fill,
            border: null,
            events: false,
          }))
        : [];
      return [
        ...fills,
        ...arcs.map(
          ({ arc, points }): DrawingPrimitive => ({
            kind: "polyline",
            key: `arc:${arc.index}`,
            points,
            stroke: properties.stroke,
            events: true,
          })
        ),
      ];
    }
    case "sineLine":
      return [
        {
          kind: "polyline",
          key: "wave",
          points: sineLinePoints(a, b, pane.width),
          stroke: properties.stroke,
          events: true,
        },
      ];
  }
}
