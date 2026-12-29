// The cursors of the left toolbar's Cursors group: which crosshair lines show,
// the CSS cursor over the panes, and what `ltxPointerEffect` draws at the pointer (the Dot's
// dot, the Demonstration ring with a ripple on click, the Magic sparkle trail).

import { registerOverlay, type Chart, type OverlayFigure } from "klinecharts";

import { resolveChartColor, themeColor } from "../display/chartColor";
import { readChartTheme, type ChartTheme } from "../display/chartTheme";
import type { ChartDrawingCursor } from "../types/client/chart";
import { overrideOverlayData } from "./overrideOverlayData";

/** The overlay that draws the pointer effects; it is never saved. */
export const POINTER_EFFECT_OVERLAY = "ltxPointerEffect";
/** The unsaved overlay group of the pointer effects. */
export const POINTER_EFFECT_GROUP_ID = "ltx-pointer-effect";

/** Above every drawing, so the effect is never hidden under one (unverified). */
const POINTER_EFFECT_Z_LEVEL = 10_000;
/** Radius (px) of the Dot cursor's dot (unverified). */
const DOT_RADIUS = 3;
/** Radius (px) of the Demonstration cursor's ring (unverified). */
const RING_RADIUS = 12;
/** How far (px) a ripple grows past the ring, and for how long (ms) (unverified). */
const RIPPLE_GROWTH = 24;
export const RIPPLE_DURATION = 600;
/**
 * How long (ms) a sparkle of the Magic trail fades, its radius (px), and the gap (px) between
 * sparkles (unverified).
 */
export const TRAIL_DURATION = 500;
const TRAIL_RADIUS = 3;
const TRAIL_SPACING = 6;
/** Fill opacity of the Demonstration ring (unverified). */
const RING_FILL_ALPHA = 0.15;

/** The crosshair lines a cursor shows, as a fragment of the chart styles. */
export type CursorStyleFragment = {
  crosshair: {
    horizontal: { line: { show: boolean } };
    vertical: { line: { show: boolean } };
  };
};

/**
 * The crosshair lines of `cursor`: both for Cross, Demonstration and Magic; only the
 * horizontal one for Horizontal cursor and the vertical one for Vertical cursor; none for Dot
 * and Arrow. The axis labels stay. Every field is set, so applying another cursor's fragment
 * replaces it.
 */
export function cursorStyles(cursor: ChartDrawingCursor): CursorStyleFragment {
  const lines = (horizontal: boolean, vertical: boolean) => ({
    crosshair: {
      horizontal: { line: { show: horizontal } },
      vertical: { line: { show: vertical } },
    },
  });
  switch (cursor) {
    case "cross":
    case "demonstration":
    case "magic":
      return lines(true, true);
    case "horizontal":
      return lines(true, false);
    case "vertical":
      return lines(false, true);
    case "dot":
    case "arrow":
      return lines(false, false);
  }
}

/**
 * The CSS cursor over the panes: none under the Dot (the dot is the pointer), the arrow for
 * Arrow (unverified); `null` keeps the library's own (the crosshair, and the hand over a drawing).
 */
export function cursorCss(cursor: ChartDrawingCursor): string | null {
  switch (cursor) {
    case "dot":
      return "none";
    case "arrow":
      return "default";
    case "cross":
    case "horizontal":
    case "vertical":
    case "demonstration":
    case "magic":
      return null;
  }
}

/** What the effect overlay draws for a cursor. */
export type PointerEffectLook = {
  /** The mark at the pointer. */
  marker: "dot" | "ring" | null;
  /** A ripple grows from each click (Demonstration). */
  ripples: boolean;
  /** Sparkles fade behind the pointer (Magic). */
  trail: boolean;
};

const NO_EFFECT: PointerEffectLook = {
  marker: null,
  ripples: false,
  trail: false,
};

/** The effect of `cursor`; the cursors without one draw nothing. */
export function pointerEffectLook(
  cursor: ChartDrawingCursor
): PointerEffectLook {
  switch (cursor) {
    case "dot":
      return { marker: "dot", ripples: false, trail: false };
    case "demonstration":
      return { marker: "ring", ripples: true, trail: false };
    case "magic":
      return { marker: null, ripples: false, trail: true };
    case "cross":
    case "horizontal":
    case "vertical":
    case "arrow":
      return NO_EFFECT;
  }
}

/** A point of a pane (px in its drawing area) at a time (ms). */
export type PointerEffectPoint = { x: number; y: number; time: number };

/** The pointer and the fading marks of one pane. */
export type PointerEffectState = {
  /** The pane under the pointer, or of the marks still fading. */
  paneId: string | null;
  /** The pointer in the pane; `null` once it left the panes. */
  pointer: { x: number; y: number } | null;
  ripples: readonly PointerEffectPoint[];
  trail: readonly PointerEffectPoint[];
};

export const EMPTY_POINTER_EFFECT: PointerEffectState = {
  paneId: null,
  pointer: null,
  ripples: [],
  trail: [],
};

/**
 * The pointer moved to (`x`, `y`) of `paneId` at `now`. Moving to another pane drops the
 * marks of the old one. With `trail`, a sparkle is left once the pointer is a gap away from
 * the last one.
 */
export function movePointer(
  state: PointerEffectState,
  paneId: string,
  x: number,
  y: number,
  now: number,
  trail: boolean
): PointerEffectState {
  const samePane = state.paneId === paneId;
  const ripples = samePane ? state.ripples : [];
  const sparkles = samePane ? state.trail : [];
  const last = sparkles[sparkles.length - 1];
  const leave =
    trail &&
    (last === undefined || Math.hypot(x - last.x, y - last.y) >= TRAIL_SPACING);
  return {
    paneId,
    pointer: { x, y },
    ripples,
    trail: leave ? [...sparkles, { x, y, time: now }] : sparkles,
  };
}

/** The pointer left the panes: its mark goes, the ripples and sparkles fade out. */
export function leavePointer(state: PointerEffectState): PointerEffectState {
  return { ...state, pointer: null };
}

/** A click at the pointer starts a ripple there. */
export function addRipple(
  state: PointerEffectState,
  now: number
): PointerEffectState {
  return state.pointer === null
    ? state
    : {
        ...state,
        ripples: [...state.ripples, { ...state.pointer, time: now }],
      };
}

/** The state at `now`: ripples and sparkles that have faded out are dropped. */
export function expirePointerEffects(
  state: PointerEffectState,
  now: number
): PointerEffectState {
  const ripples = state.ripples.filter(
    ({ time }) => now - time < RIPPLE_DURATION
  );
  const trail = state.trail.filter(({ time }) => now - time < TRAIL_DURATION);
  return ripples.length === state.ripples.length &&
    trail.length === state.trail.length
    ? state
    : { ...state, ripples, trail };
}

/** Whether ripples or sparkles are still fading (the effect needs more frames). */
export function pointerEffectAnimating(state: PointerEffectState): boolean {
  return state.ripples.length > 0 || state.trail.length > 0;
}

/** The colours of the effects, from the theme tokens. */
export type PointerEffectColors = {
  /** The Dot cursor's dot. */
  dot: string;
  /** The ring, the ripples and the sparkles at `alpha` opacity. */
  accent: (alpha: number) => string;
};

/** The effect colours of `theme`: the dot in `foreground`, the rest in `primary`. */
export function pointerEffectColors(theme: ChartTheme): PointerEffectColors {
  return {
    dot: resolveChartColor(themeColor("foreground"), theme),
    accent: (alpha) => resolveChartColor(themeColor("primary", alpha), theme),
  };
}

function progress(point: PointerEffectPoint, now: number, duration: number) {
  return Math.min(Math.max((now - point.time) / duration, 0), 1);
}

/**
 * What the overlay draws at `now`: each ripple grows and fades over its duration, each
 * sparkle shrinks and fades over its own, and the marker sits at the pointer. The figures
 * take no pointer events.
 */
export function pointerEffectFigures(
  state: PointerEffectState,
  look: PointerEffectLook,
  now: number,
  colors: PointerEffectColors
): OverlayFigure[] {
  const ripples = look.ripples
    ? state.ripples.map((ripple): OverlayFigure => {
        const done = progress(ripple, now, RIPPLE_DURATION);
        return {
          type: "circle",
          ignoreEvent: true,
          attrs: {
            x: ripple.x,
            y: ripple.y,
            r: RING_RADIUS + RIPPLE_GROWTH * done,
          },
          styles: {
            style: "stroke",
            borderColor: colors.accent(1 - done),
            borderSize: 2,
          },
        };
      })
    : [];
  const sparkles = look.trail
    ? state.trail.map((sparkle): OverlayFigure => {
        const done = progress(sparkle, now, TRAIL_DURATION);
        return {
          type: "circle",
          ignoreEvent: true,
          attrs: { x: sparkle.x, y: sparkle.y, r: TRAIL_RADIUS * (1 - done) },
          styles: { style: "fill", color: colors.accent(1 - done) },
        };
      })
    : [];
  const { pointer } = state;
  const marker: OverlayFigure[] = [];
  if (pointer !== null) {
    switch (look.marker) {
      case "dot":
        marker.push({
          type: "circle",
          ignoreEvent: true,
          attrs: { x: pointer.x, y: pointer.y, r: DOT_RADIUS },
          styles: { style: "fill", color: colors.dot },
        });
        break;
      case "ring":
        marker.push({
          type: "circle",
          ignoreEvent: true,
          attrs: { x: pointer.x, y: pointer.y, r: RING_RADIUS },
          styles: {
            style: "stroke_fill",
            color: colors.accent(RING_FILL_ALPHA),
            borderColor: colors.accent(1),
            borderSize: 1,
          },
        });
        break;
      case null:
        break;
    }
  }
  return [...ripples, ...sparkles, ...marker];
}

/** What the effect overlay draws: figures in the pane's pixels. */
export type PointerEffectData = { figures: readonly OverlayFigure[] };

/**
 * The pointer effects (`POINTER_EFFECT_OVERLAY`): draws the figures it is given. It is locked
 * and takes no pointer events, so it is never selected, moved or hit by the drawing tools.
 */
registerOverlay<PointerEffectData>({
  name: POINTER_EFFECT_OVERLAY,
  totalStep: 2,
  lock: true,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ overlay }) => [...(overlay.extendData?.figures ?? [])],
});

/** The ids of the chart's panes. */
function paneIds(chart: Chart): string[] {
  const options = chart.getPaneOptions();
  if (Array.isArray(options)) {
    return options.map(({ id }) => id);
  }
  return options === null ? [] : [options.id];
}

/**
 * Applies `cursor` to `chart` until the returned function is called: the CSS cursor over the
 * panes' drawing areas (where the library shows its crosshair, never over its hand on a
 * drawing) and the effect at the pointer, drawn by `POINTER_EFFECT_OVERLAY` on the pane under
 * the pointer. The pointer is followed with the chart's mouse events, since the library
 * reports no crosshair change when the crosshair goes (over a drawing, off the chart). The
 * crosshair lines are the chart styles' part (`cursorStyles`).
 */
export function attachPointerEffect(
  chart: Chart,
  cursor: ChartDrawingCursor
): () => void {
  const css = cursorCss(cursor);
  const look = pointerEffectLook(cursor);
  const drawsEffect = look.marker !== null || look.ripples || look.trail;
  const root = chart.getDom();
  if (root === null || (css === null && !drawsEffect)) {
    return () => undefined;
  }
  const colors = pointerEffectColors(readChartTheme(root));
  const styled = new Set<HTMLElement>();
  let state = EMPTY_POINTER_EFFECT;
  let overlay: { id: string; paneId: string } | null = null;
  let frame = 0;

  const removeOverlay = () => {
    if (overlay !== null) {
      chart.removeOverlay({ id: overlay.id });
      overlay = null;
    }
  };

  const render = () => {
    const now = performance.now();
    state = expirePointerEffects(state, now);
    const figures = pointerEffectFigures(state, look, now, colors);
    const first = chart.getDataList()[0];
    if (state.paneId === null || figures.length === 0 || first === undefined) {
      removeOverlay();
      return;
    }
    const extendData: PointerEffectData = { figures };
    if (overlay !== null && overlay.paneId === state.paneId) {
      // The figures replace the old ones: an ended ripple or sparkle leaves no frozen copy.
      overrideOverlayData(chart, { id: overlay.id, extendData });
    } else {
      removeOverlay();
      const created = chart.createOverlay({
        name: POINTER_EFFECT_OVERLAY,
        groupId: POINTER_EFFECT_GROUP_ID,
        paneId: state.paneId,
        lock: true,
        zLevel: POINTER_EFFECT_Z_LEVEL,
        points: [{ timestamp: first.timestamp, value: 0 }],
        extendData,
      });
      overlay =
        typeof created === "string"
          ? { id: created, paneId: state.paneId }
          : null;
    }
  };

  const tick = () => {
    frame = 0;
    render();
    if (pointerEffectAnimating(state)) {
      schedule();
    }
  };

  const schedule = () => {
    if (frame === 0) {
      frame = requestAnimationFrame(tick);
    }
  };

  const onMove = (event: MouseEvent) => {
    const target = event.target;
    for (const paneId of paneIds(chart)) {
      const main = chart.getDom(paneId, "main");
      if (
        main === null ||
        !(target instanceof Node) ||
        !main.contains(target)
      ) {
        continue;
      }
      // The library writes its own cursor when it changes (crosshair, or the hand over a
      // drawing); its mouse handler ran first, so the crosshair is replaced here.
      if (
        css !== null &&
        (main.style.cursor === "" || main.style.cursor === "crosshair")
      ) {
        main.style.cursor = css;
        styled.add(main);
      }
      if (drawsEffect) {
        const rect = main.getBoundingClientRect();
        state = movePointer(
          state,
          paneId,
          event.clientX - rect.left,
          event.clientY - rect.top,
          performance.now(),
          look.trail
        );
        schedule();
      }
      return;
    }
    if (drawsEffect && state.pointer !== null) {
      state = leavePointer(state);
      schedule();
    }
  };

  const onLeave = () => {
    if (drawsEffect) {
      state = leavePointer(state);
      schedule();
    }
  };

  const onDown = () => {
    if (look.ripples) {
      state = addRipple(state, performance.now());
      schedule();
    }
  };

  root.addEventListener("mousemove", onMove);
  root.addEventListener("mouseleave", onLeave);
  root.addEventListener("mousedown", onDown);
  return () => {
    root.removeEventListener("mousemove", onMove);
    root.removeEventListener("mouseleave", onLeave);
    root.removeEventListener("mousedown", onDown);
    if (frame !== 0) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    removeOverlay();
    styled.forEach((main) => {
      if (main.style.cursor === css) {
        main.style.cursor = "";
      }
    });
  };
}
