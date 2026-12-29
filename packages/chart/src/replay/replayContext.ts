import { createContext, useContext, type Dispatch } from "react";

import type { DrawingSession } from "../drawings/drawingSessionContext";
import type { ChartReplaySession } from "../types/client/chart";
import type { ReplayFeed, ReplayStepResult } from "./replayDataLoader";
import type {
  ReplayAction,
  ReplayControls,
  ReplayRange,
  ReplaySpeed,
  ReplayState,
} from "./replayState";
import type { ReplaySyncMode } from "./replaySync";

/** "Replay on ▸ Current chart / All charts" of a chart in a layout. */
export type ReplaySessionSync = {
  mode: ReplaySyncMode;
  setMode: (mode: ReplaySyncMode) => void;
};

/** Bar replay of one chart (`ReplayProvider`). */
export type ReplaySession = ReplayControls & {
  state: ReplayState;
  /** The chart interval (s). */
  timeframe: number;
  /** A bounded source (backtest replay): its range. */
  range: ReplayRange | null;
  /**
   * Open time (ms) of the newest revealed step bar; `null` when no replay is running. Live
   * parts hide what comes after it (drawings, synced cursors).
   */
  cursor: number | null;
  /** Keyboard shortcuts are on for this chart (the active chart). */
  hotkeysEnabled: boolean;
  /** Why replay cannot start on this chart now (chart type); `null` when it can. */
  unavailableReason: string | null;
  /** The intervals (s) the market source has; empty: not known (every interval loads as it is). */
  supportedTimeframes: readonly number[];
  /** The update intervals (s) offered besides "Same as chart"; empty: "Same as chart" only. */
  updateIntervals: readonly number[];
  /** The last session of this symbol that Continue resumes; `null` hides Continue. */
  lastSession: ChartReplaySession | null;
  /** Replay on the layout's charts; `null` on a chart without a layout or alone in it. */
  sync: ReplaySessionSync | null;
  /** "Select the first available day" is looking for the day. */
  findingFirstDay: boolean;
  /** Select bar: a vertical line follows the pointer; a click starts there. */
  selectBar: () => void;
  cancelPick: () => void;
  /** Select date: start at the bar of `time` (ms). */
  startAtDate: (time: number) => void;
  /** Select the first available day. */
  startAtFirstDay: () => void;
  /** Random bar: a random loaded bar, never the newest. */
  startAtRandomBar: () => void;
  /** Continue the last session: its interval and its bar. */
  continueLastSession: () => void;
  stepForward: () => void;
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  setSpeed: (speed: ReplaySpeed) => void;
  /** Step by bars of `updateInterval` seconds; `null`: "Same as chart". */
  setUpdateInterval: (updateInterval: number | null) => void;
  /** Jump to real-time chart: the live chart, with the panel waiting for a new start point. */
  jumpToRealtime: () => void;
  exit: () => void;
};

export const ReplaySessionContext = createContext<ReplaySession | null>(null);

/** The bar replay of the chart; `null` without a `ReplayProvider` or with replay hidden. */
export function useReplaySession(): ReplaySession | null {
  return useContext(ReplaySessionContext);
}

/**
 * Select bar (the Replay button, the panel's Select bar, the start menu): an armed tool is
 * disarmed first, so its overlay in progress goes and the next click picks the start bar.
 */
export function startReplayBarSelection(
  replay: Pick<ReplaySession, "selectBar">,
  drawings: Pick<DrawingSession, "armed" | "disarm"> | null
): void {
  if (drawings !== null && drawings.armed !== null) {
    drawings.disarm();
  }
  replay.selectBar();
}

/**
 * Where the replay data loader (`KLineReplayDataLoader`) plugs its feed into the provider: the
 * provider steps the attached feed, and the feed reports to the provider's state.
 */
export type ReplayFeedSlot = {
  /** Steps go to `feed` until the returned function detaches it. */
  attach: (feed: ReplayFeed) => () => void;
  /** Steps the attached feed; `not_ready` without one. */
  step: () => ReplayStepResult;
  /** Reveals what closed by `edge` (ms) on the attached feed; nothing without one. */
  advanceTo: (edge: number) => void;
  loaded: (generation: number, cursor: number | null) => void;
  advanced: (generation: number, cursor: number, ended: boolean) => void;
  ended: (generation: number) => void;
  /** Replaces the hooks (the provider passes those of its latest render). */
  setHooks: (hooks: ReplayFeedHooks) => void;
};

/** What the provider hears of the feed besides its state (the layout's replay sync). */
export type ReplayFeedHooks = {
  /** The feed loaded the target; `cursor` as in `ReplayFeedSlot.loaded`. */
  onLoaded?: (generation: number, cursor: number | null) => void;
  /** A step revealed the step bar that opens at `cursor`. */
  onAdvanced?: (generation: number, cursor: number) => void;
};

/** The slot of a provider: every report goes to `dispatch`, then to the hooks set last. */
export function createReplayFeedSlot(
  dispatch: Dispatch<ReplayAction>
): ReplayFeedSlot {
  let attached: ReplayFeed | null = null;
  let current: ReplayFeedHooks = {};

  return {
    attach: (feed) => {
      attached = feed;
      return () => {
        if (attached === feed) {
          attached = null;
        }
      };
    },
    step: () => attached?.step() ?? "not_ready",
    advanceTo: (edge) => attached?.advanceTo(edge),
    loaded: (generation, cursor) => {
      dispatch({ type: "loaded", generation, cursor });
      current.onLoaded?.(generation, cursor);
    },
    advanced: (generation, cursor, ended) => {
      dispatch({ type: "advanced", generation, cursor, ended });
      current.onAdvanced?.(generation, cursor);
    },
    ended: (generation) => dispatch({ type: "ended", generation }),
    setHooks: (next) => {
      current = next;
    },
  };
}

export const ReplayFeedContext = createContext<ReplayFeedSlot | null>(null);

/** The feed slot of the chart's `ReplayProvider`; `null` without one. */
export function useReplayFeedSlot(): ReplayFeedSlot | null {
  return useContext(ReplayFeedContext);
}
