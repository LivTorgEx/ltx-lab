import type { Chart } from "klinecharts";

import { lastBarOutOfView, mainPaneWidth } from "./timeScaleActions";

/** What the resized-chart view uses of a chart (a klinecharts `Chart` is one). */
export type ResizedViewChart = Pick<
  Chart,
  | "getSize"
  | "getVisibleRange"
  | "getDataList"
  | "getBarSpace"
  | "getOffsetRightDistance"
  | "scrollToRealTime"
  | "scrollToDataIndex"
  | "scrollByDistance"
>;

/** The resized-chart view of one chart: `resizedChartView`. */
export type ResizedChartView = {
  /** Call on every `onVisibleRangeChange` of the chart. */
  visibleRangeChanged: () => void;
  /**
   * Call on every `onScroll` and `onZoom` of the chart, and on every view the app sets itself
   * (`subscribeViewSet`).
   */
  moved: () => void;
  /**
   * Call after each resize of the chart root, once klinecharts laid the chart out at the new
   * size. Brings back the view a layout without the width for it took, or real time for a chart
   * that opened without the width for it, as far as this width holds it. It does so once per
   * root width: a resize that kept the width does nothing.
   */
  restore: () => void;
};

/** The pixels a restored right offset may fall short of the kept one (rounding). */
const RIGHT_OFFSET_TOLERANCE = 0.5;

/** The fewest bars klinecharts keeps in view as the last bar moves left (2 by default). */
const LEFT_MIN_VISIBLE_BARS = 2;

/** The view a resize keeps: whether the last bar is in view, and the bars right of it. */
type RightEdge = {
  lastBarInView: boolean;
  /** Bars between the last bar and the pane's right edge (0 when the last bar is at or past it). */
  rightBars: number;
};

/** The root width of the chart's last layout (`getSize()`: klinecharts caches it on a resize). */
function laidOutWidth(chart: Pick<ResizedViewChart, "getSize">): number {
  return chart.getSize()?.width ?? 0;
}

function rightEdge(chart: ResizedViewChart): RightEdge {
  return {
    lastBarInView: !lastBarOutOfView(
      chart.getVisibleRange(),
      chart.getDataList().length
    ),
    rightBars: chart.getOffsetRightDistance() / chart.getBarSpace().bar,
  };
}

/**
 * Whether this width holds the last bar back: the pane has no room for more space right of it
 * (klinecharts' `_adjustVisibleRange` keeps it at most `pane bars - 2` bars right of the pane edge).
 */
function heldByPaneWidth(chart: ResizedViewChart): boolean {
  const bar = chart.getBarSpace().bar;
  const shownBars = Math.min(LEFT_MIN_VISIBLE_BARS, chart.getDataList().length);
  return (
    (mainPaneWidth(chart) ?? 0) -
      chart.getOffsetRightDistance() -
      shownBars * bar <=
    RIGHT_OFFSET_TOLERANCE
  );
}

/** Whether `now` shows less of the space right of the last bar than `kept`. */
function rightEdgeLost(
  chart: ResizedViewChart,
  kept: RightEdge,
  now: RightEdge
): boolean {
  return (
    !now.lastBarInView ||
    (kept.rightBars - now.rightBars) * chart.getBarSpace().bar >
      RIGHT_OFFSET_TOLERANCE
  );
}

/**
 * Keeps a chart's right edge through a resize: a chart whose last bar was in view shows it again
 * with the same space right of it once the chart has the width for it.
 *
 * klinecharts keeps the bars right of the last bar on a resize, but a layout narrower than that
 * space plus two bars (a phone width while the app's sidebar margin is still animating away, or
 * no width at all: `display: none` on an ancestor, as the compact trade page's closed chart, or a
 * chart created hidden) pulls the last bar back to `pane bars - 2` bars right of the pane edge,
 * and the later, wider layout only checks the bounds again. So the newest bars stayed at or under
 * the price axis with "Scroll to the most recent bar" shown, without a scroll by the user.
 *
 * The view records the right edge on each view change that is not a layout at a new root width.
 * When such a layout takes space right of the last bar (or the last bar itself), the recorded
 * edge is owed: `restore` scrolls back to it after each resize to a new root width until a width
 * holds it. A scroll or zoom (`moved`) drops what is owed, and so does a view the app sets itself
 * (Reset chart view and Reset time scale move it with a new right offset, which klinecharts does
 * not report as a scroll) and a restore that reached it. A chart scrolled back from the last bar
 * keeps its view, as klinecharts keeps it.
 *
 * The bounds of the time scale depend on the pane's width only. So after a restore, a resize
 * that keeps the root width (a new height, such as a bar docked under the pane) leaves nothing
 * more to bring back, and a second restore would only undo a view set since (a new period's
 * real time, the forecast's room). The next restore waits for a new root width.
 *
 * A chart opens on real time, as klinecharts opens a chart, also when it opens without the width
 * for it: created hidden, or created during the narrow frames (a page that mounts its chart again
 * at the phone breakpoint while the sidebar margin animates away). Such a chart never had a view
 * of its own to record, so every chart owes real time from the start: `restore` scrolls to it
 * once per root width until a width holds it, then records it as the kept edge. A chart that opened
 * with the width is on real time already, so that scroll does not move it.
 */
export function resizedChartView(chart: ResizedViewChart): ResizedChartView {
  let width = laidOutWidth(chart);
  // The view a resize keeps, recorded once nothing is owed.
  let kept: RightEdge | null = null;
  // The bars right of the last bar a restore brings back, or real time.
  let owed: number | "realTime" | null = "realTime";
  // The view changes of a restore are not the user's.
  let restoring = false;
  // Whether a restore ran at the current root width.
  let restoredAtWidth = false;

  return {
    visibleRangeChanged: () => {
      if (restoring) {
        return;
      }
      const next = laidOutWidth(chart);
      if (next !== width) {
        width = next;
        restoredAtWidth = false;
        const now = rightEdge(chart);
        if (
          owed === null &&
          kept !== null &&
          kept.lastBarInView &&
          rightEdgeLost(chart, kept, now)
        ) {
          owed = kept.rightBars;
        }
        return;
      }
      // Live bars and updates keep what is owed: the narrow layout moved the view, not them.
      if (owed === null && width > 0) {
        kept = rightEdge(chart);
      }
    },
    moved: () => {
      if (restoring || laidOutWidth(chart) <= 0) {
        return;
      }
      owed = null;
      kept = rightEdge(chart);
    },
    restore: () => {
      const lastIndex = chart.getDataList().length - 1;
      if (
        owed === null ||
        restoredAtWidth ||
        laidOutWidth(chart) <= 0 ||
        lastIndex < 0
      ) {
        return;
      }
      restoredAtWidth = true;
      restoring = true;
      if (owed === "realTime") {
        chart.scrollToRealTime();
      } else {
        // The last bar at the pane's right edge, then the owed bars right of it (klinecharts
        // holds both scrolls to the bounds of this width).
        chart.scrollToDataIndex(lastIndex);
        chart.scrollByDistance(-owed * chart.getBarSpace().bar);
      }
      restoring = false;
      const now = rightEdge(chart);
      const reached =
        owed === "realTime"
          ? !heldByPaneWidth(chart)
          : now.lastBarInView &&
            (owed - now.rightBars) * chart.getBarSpace().bar <=
              RIGHT_OFFSET_TOLERANCE;
      if (reached) {
        owed = null;
        kept = now;
      }
    },
  };
}
