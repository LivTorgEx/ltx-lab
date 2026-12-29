import {
  matchingShortcuts,
  type ShortcutKeyEvent,
} from "../constants/shortcuts";
import { intervalPlan } from "../data/customIntervals";
import type { ChartReplaySession } from "../types/client/chart";
import {
  keptUpdateInterval,
  replayBarEnd,
  replayStartCursor,
  replayStartMarker,
  type ReplayStartPoint,
} from "./replayIntervals";

/**
 * Replay speeds (unverified): updates per second while playing (1x is one update per second),
 * in the order the speed menu lists them.
 */
export const REPLAY_SPEEDS = [10, 7, 5, 3, 1, 0.5, 0.3, 0.1] as const;

export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

/** A replay speed as a menu value ("10", "0.5", …). */
export type ReplaySpeedValue = `${ReplaySpeed}`;

export const DEFAULT_REPLAY_SPEED: ReplaySpeed = 1;

export function replaySpeedValue(speed: ReplaySpeed): ReplaySpeedValue {
  return `${speed}`;
}

export function replaySpeedFromValue(value: ReplaySpeedValue): ReplaySpeed {
  return (
    REPLAY_SPEEDS.find((speed) => replaySpeedValue(speed) === value) ??
    DEFAULT_REPLAY_SPEED
  );
}

/** The speed menu's text of a speed: "10x", "0.5x". */
export function replaySpeedLabel(speed: ReplaySpeed): string {
  return `${speed}x`;
}

/** Time (ms) from one update to the next while playing. */
export function replayStepInterval(speed: ReplaySpeed): number {
  return 1_000 / speed;
}

/**
 * Wait (ms) before the next step while playing: the step interval minus the time the last
 * step took until the chart drew it, so slow frames do not stretch the interval.
 */
export function replayStepDelay(interval: number, elapsed: number): number {
  return Math.max(0, interval - elapsed);
}

/**
 * Times (ms) of a bounded replay source (a backtest run): bars open in `[start, end)`. The
 * cursor stays inside it. A market replay has no range.
 */
export type ReplayRange = { start: number; end: number };

/**
 * What the replay feed loads after a reset. The chart shows the bars of `timeframe` (s) up
 * to `cursor` (ms), the open of the newest revealed step bar: a chart bar with "Same as
 * chart" (`updateInterval` `null`), else an update bar of `updateInterval` seconds, whose
 * chart bar forms from the update bars revealed so far. A new start, a timeframe switch and
 * an update interval change each make a new target with a higher `generation`; reports of an
 * older generation are stale.
 */
export type ReplayTarget = {
  generation: number;
  timeframe: number;
  cursor: number;
  updateInterval: number | null;
};

/** A running replay: the chart shows only the bars up to the cursor. */
export type ActiveReplay = {
  status: "active";
  /** The last reset; the feed loads the revealed bars from it. */
  target: ReplayTarget;
  /** Time (ms) the start point's line marks on the chart. */
  start: number;
  /**
   * Open time (ms) of the newest revealed step bar. Until the feed has loaded the target it is
   * `target.cursor`, the latest open time a revealed step bar can have.
   */
  cursor: number;
  /** The feed has delivered the bars of the target and takes steps. */
  loaded: boolean;
  playing: boolean;
  speed: ReplaySpeed;
  /** The source has no bar after the cursor. */
  ended: boolean;
  /** The user is choosing a new start bar; the replay stays until a bar is chosen. */
  picking: boolean;
};

/** The live chart while the user chooses the start point (also after Jump to real-time chart). */
export type PickingReplay = {
  status: "picking";
  speed: ReplaySpeed;
  /** The update interval the next start uses; `null`: "Same as chart". */
  updateInterval: number | null;
  /** Generation of the last target, so a new start never reuses one. */
  generation: number;
};

/**
 * - `off`: the live chart.
 * - `picking`: the live chart with the replay panel, waiting for a start point.
 * - `active`: the replay.
 */
export type ReplayState = { status: "off" } | PickingReplay | ActiveReplay;

export const REPLAY_OFF: ReplayState = { status: "off" };

export type ReplayAction =
  /** Choose a start bar on the chart. */
  | { type: "pick" }
  | { type: "cancelPick" }
  /** Start (or restart) at `point` on `timeframe` (s). */
  | { type: "start"; point: ReplayStartPoint; timeframe: number }
  /** The feed loaded the target; `cursor` is the newest revealed step bar (`null`: none). */
  | { type: "loaded"; generation: number; cursor: number | null }
  /** A step revealed the step bar that opens at `cursor`; `ended`: it was the last one. */
  | { type: "advanced"; generation: number; cursor: number; ended: boolean }
  /** The source has no bar after the cursor. */
  | { type: "ended"; generation: number }
  | { type: "play" }
  | { type: "pause" }
  | { type: "setSpeed"; speed: ReplaySpeed }
  /** Step by bars of `updateInterval` seconds; `null`: "Same as chart". */
  | { type: "setUpdateInterval"; updateInterval: number | null }
  /** The chart switched to `timeframe` (s). */
  | { type: "timeframe"; timeframe: number }
  /** Show the live chart; the panel stays, waiting for a new start point. */
  | { type: "jumpToRealtime" }
  | { type: "exit" };

function assertNever(value: never): never {
  throw new Error(`Unexpected replay action: ${JSON.stringify(value)}`);
}

/** The step bars' interval (s): the update interval, else the chart interval. */
export function replayStepTimeframe(target: ReplayTarget): number {
  return target.updateInterval ?? target.timeframe;
}

/**
 * The replay reloaded at the step bar that opens at `cursor`: a new generation, paused,
 * waiting for the feed.
 */
function reset(
  state: ActiveReplay,
  cursor: number,
  timeframe: number,
  updateInterval: number | null
): ActiveReplay {
  return {
    ...state,
    target: {
      generation: state.target.generation + 1,
      timeframe,
      cursor,
      updateInterval,
    },
    cursor,
    loaded: false,
    playing: false,
    ended: false,
  };
}

/**
 * The reset that keeps what closed by the close of the cursor's step bar, with step bars of
 * `updateInterval` on `timeframe`. The feed finds the bars from the real bars (no epoch
 * arithmetic for the chart bars: weekly bars open on any weekday): a step bar opening at
 * `open` closes at its end, so it is revealed when its end is at or before that close.
 */
function resetAtClose(
  state: ActiveReplay,
  timeframe: number,
  updateInterval: number | null
): ActiveReplay {
  const close = replayBarEnd(state.cursor, replayStepTimeframe(state.target));
  const cursor = replayStartCursor(
    { kind: "edge", edge: close, marker: state.start },
    timeframe,
    updateInterval
  );
  return reset(state, cursor, timeframe, updateInterval);
}

/** Whether a feed report belongs to the current target. */
function isCurrent(
  state: ReplayState,
  generation: number
): state is ActiveReplay {
  return state.status === "active" && state.target.generation === generation;
}

/** A replay waiting for a start point, with the defaults of a new session. */
function newPicking(generation: number): PickingReplay {
  return {
    status: "picking",
    speed: DEFAULT_REPLAY_SPEED,
    updateInterval: null,
    generation,
  };
}

/** Start choosing a start bar; a running replay pauses and stays until a bar is chosen. */
function pick(state: ReplayState): ReplayState {
  switch (state.status) {
    case "off":
      return newPicking(0);
    case "picking":
      return state;
    case "active":
      return state.picking
        ? state
        : { ...state, picking: true, playing: false };
  }
}

function cancelPick(state: ReplayState): ReplayState {
  switch (state.status) {
    case "off":
      return state;
    case "picking":
      return REPLAY_OFF;
    case "active":
      return state.picking ? { ...state, picking: false } : state;
  }
}

function start(
  state: ReplayState,
  point: ReplayStartPoint,
  timeframe: number
): ReplayState {
  const prior =
    state.status === "off"
      ? newPicking(0)
      : state.status === "picking"
        ? state
        : {
            status: "picking" as const,
            speed: state.speed,
            updateInterval: state.target.updateInterval,
            generation: state.target.generation,
          };
  const updateInterval = keptUpdateInterval(timeframe, prior.updateInterval);
  const cursor = replayStartCursor(point, timeframe, updateInterval);
  return {
    status: "active",
    target: {
      generation: prior.generation + 1,
      timeframe,
      cursor,
      updateInterval,
    },
    start: replayStartMarker(point),
    cursor,
    loaded: false,
    playing: false,
    speed: prior.speed,
    ended: false,
    picking: false,
  };
}

/**
 * A new update interval: the next start uses it; a running replay reloads at the close of its
 * cursor's step bar with step bars of the new interval (an interval that does not fit the
 * chart interval steps by chart bars).
 */
function setUpdateInterval(
  state: ReplayState,
  update: number | null
): ReplayState {
  switch (state.status) {
    case "off":
      return state;
    case "picking":
      return state.updateInterval === update
        ? state
        : { ...state, updateInterval: update };
    case "active": {
      const updateInterval = keptUpdateInterval(state.target.timeframe, update);
      return updateInterval === state.target.updateInterval
        ? state
        : resetAtClose(state, state.target.timeframe, updateInterval);
    }
  }
}

export function replayReducer(
  state: ReplayState,
  action: ReplayAction
): ReplayState {
  switch (action.type) {
    case "pick":
      return pick(state);
    case "cancelPick":
      return cancelPick(state);
    case "start":
      return start(state, action.point, action.timeframe);
    case "loaded":
      if (!isCurrent(state, action.generation)) {
        return state;
      }
      return {
        ...state,
        loaded: true,
        cursor: action.cursor ?? state.target.cursor,
      };
    case "advanced":
      if (!isCurrent(state, action.generation)) {
        return state;
      }
      return {
        ...state,
        cursor: action.cursor,
        ended: action.ended,
        playing: state.playing && !action.ended,
      };
    case "ended":
      if (!isCurrent(state, action.generation)) {
        return state;
      }
      return { ...state, ended: true, playing: false };
    case "play":
      if (state.status !== "active" || !state.loaded || state.ended) {
        return state;
      }
      return { ...state, playing: true, picking: false };
    case "pause":
      if (state.status !== "active" || !state.playing) {
        return state;
      }
      return { ...state, playing: false };
    case "setSpeed":
      if (state.status === "off" || state.speed === action.speed) {
        return state;
      }
      return { ...state, speed: action.speed };
    case "setUpdateInterval":
      return setUpdateInterval(state, action.updateInterval);
    case "timeframe":
      if (
        state.status !== "active" ||
        state.target.timeframe === action.timeframe
      ) {
        return state;
      }
      return resetAtClose(
        state,
        action.timeframe,
        keptUpdateInterval(action.timeframe, state.target.updateInterval)
      );
    case "jumpToRealtime":
      if (state.status !== "active") {
        return state;
      }
      return {
        status: "picking",
        speed: state.speed,
        updateInterval: state.target.updateInterval,
        generation: state.target.generation,
      };
    case "exit":
      return REPLAY_OFF;
    default:
      return assertNever(action);
  }
}

/** Open time (ms) of the newest revealed step bar; `null` when no replay is running. */
export function replayCursor(state: ReplayState): number | null {
  return state.status === "active" ? state.cursor : null;
}

/** The update interval (s) the panel shows; `null`: "Same as chart" (also when no replay runs). */
export function replayUpdateInterval(state: ReplayState): number | null {
  switch (state.status) {
    case "off":
      return null;
    case "picking":
      return state.updateInterval;
    case "active":
      return state.target.updateInterval;
  }
}

/** The speed the panel shows. */
export function replaySpeed(state: ReplayState): ReplaySpeed {
  return state.status === "off" ? DEFAULT_REPLAY_SPEED : state.speed;
}

/** What the replay controls can do now. */
export type ReplayControls = {
  canStepForward: boolean;
  canPlay: boolean;
};

/** Steps and play need the loaded feed and a bar after the cursor. */
export function replayControls(state: ReplayState): ReplayControls {
  if (state.status !== "active" || !state.loaded || state.ended) {
    return { canStepForward: false, canPlay: false };
  }
  return { canStepForward: true, canPlay: true };
}

/** `time` inside a bounded source: from its start to the open of its last bar. */
function clampToRange(
  time: number,
  range: ReplayRange,
  timeframe: number
): number {
  const last = Math.max(range.start, range.end - timeframe * 1_000);
  return Math.min(Math.max(time, range.start), last);
}

/** Open times (ms) of the first and last bar on the chart. */
export type ReplayBarSpan = { first: number; last: number };

/**
 * The start of a replay picked at `time` (the open of the clicked bar), or `null` to ignore
 * the pick: a time after the last bar on the chart (the future), or a chart without bars. A
 * time before the first bar starts at the first bar; a bounded source keeps the start inside
 * its range.
 */
export function replayStartTime(
  time: number,
  bars: ReplayBarSpan | null,
  range: ReplayRange | null,
  timeframe: number
): number | null {
  if (bars === null || time > bars.last) {
    return null;
  }
  const start = Math.max(time, bars.first);
  return range === null ? start : clampToRange(start, range, timeframe);
}

/**
 * The start of a replay at a date (Select date, Continue): inside the range of a bounded
 * source; a market replay never starts after `now`.
 */
export function replayDateStart(
  time: number,
  range: ReplayRange | null,
  timeframe: number,
  now: number
): number {
  return range === null
    ? Math.min(time, now)
    : clampToRange(time, range, timeframe);
}

/**
 * Random bar: the open of a uniformly random bar of `opens` (the loaded bars, oldest first)
 * except the newest one, inside the range of a bounded source; `null` when there is none.
 * `random` returns a number in `[0, 1)`.
 */
export function randomReplayBar(
  opens: readonly number[],
  range: ReplayRange | null,
  random: () => number
): number | null {
  const candidates = opens
    .slice(0, -1)
    .filter(
      (open) => range === null || (open >= range.start && open < range.end)
    );
  const index = Math.min(
    candidates.length - 1,
    Math.floor(random() * candidates.length)
  );
  return candidates[index] ?? null;
}

/** What Continue starts: the stored session's interval and its bar. */
export type ReplayContinue = { timeframe: number; point: ReplayStartPoint };

/**
 * Continue (start menu): the stored last session when it belongs to this chart's symbol, on
 * a market replay, with an interval the symbol's bars still build; `null` hides the row.
 */
export function replayContinue(
  lastSession: ChartReplaySession | null,
  symbolKey: string,
  range: ReplayRange | null,
  supportedTimeframes: readonly number[]
): ReplayContinue | null {
  if (
    lastSession === null ||
    symbolKey === "" ||
    lastSession.symbolKey !== symbolKey ||
    range !== null ||
    intervalPlan(lastSession.timeframe, supportedTimeframes) === null
  ) {
    return null;
  }
  return {
    timeframe: lastSession.timeframe,
    point: { kind: "time", time: lastSession.cursorTime },
  };
}

/**
 * The session Continue resumes after this replay: the symbol, the chart interval and the
 * cursor; `null` while no loaded replay runs.
 */
export function replaySessionOf(
  state: ReplayState,
  symbolKey: string
): ChartReplaySession | null {
  if (state.status !== "active" || !state.loaded || symbolKey === "") {
    return null;
  }
  return {
    symbolKey,
    timeframe: state.target.timeframe,
    cursorTime: state.cursor,
  };
}

/** What a replay key does (`constants/shortcuts.ts`, scope `replay`). */
export type ReplayKeyCommand = "play_pause" | "step_forward";

/**
 * The replay command of a key: Shift+Down plays or pauses, Shift+Right steps forward; any
 * other key (the plain arrows scroll the chart, as TradingView) is no replay key.
 */
export function replayKeyCommand(
  event: ShortcutKeyEvent,
  apple: boolean
): ReplayKeyCommand | null {
  const [shortcut] = matchingShortcuts(event, "replay", apple);
  switch (shortcut?.id) {
    case "replay_play_pause":
      return "play_pause";
    case "replay_step":
      return "step_forward";
    default:
      return null;
  }
}
