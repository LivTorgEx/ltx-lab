import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import type { ShortcutKeyEvent } from "../constants/shortcuts";
import type { KLineQueryParams } from "../data/klineQuery";
import { createReplayFeed } from "./replayDataLoader";
import {
  DEFAULT_REPLAY_SPEED,
  REPLAY_OFF,
  REPLAY_SPEEDS,
  randomReplayBar,
  replayContinue,
  replayControls,
  replayCursor,
  replayDateStart,
  replayKeyCommand,
  replayReducer,
  replaySessionOf,
  replaySpeed,
  replaySpeedFromValue,
  replaySpeedLabel,
  replaySpeedValue,
  replayStartTime,
  replayStepDelay,
  replayStepInterval,
  replayUpdateInterval,
  type ActiveReplay,
  type ReplayAction,
  type ReplayState,
} from "./replayState";

const MINUTE_S = 60;
const HOUR_S = 3_600;
const HOUR_MS = 3_600_000;
const DAY_S = 86_400;
const DAY_MS = 86_400_000;
const WEEK_S = 604_800;
const WEEK_MS = 604_800_000;
const T0 = Date.UTC(2026, 11, 1);
const SYMBOL = "exchange#base-quote#swap";

function run(state: ReplayState, ...actions: ReplayAction[]): ReplayState {
  return actions.reduce(replayReducer, state);
}

function active(state: ReplayState): ActiveReplay {
  assert.equal(state.status, "active");
  if (state.status !== "active") {
    throw new Error("the replay is not running");
  }
  return state;
}

function startAtBar(open: number, timeframe: number): ReplayAction {
  return { type: "start", point: { kind: "bar", open }, timeframe };
}

/** A replay started at the bar `T0 + 10h` on 1h whose feed loaded the bars. */
function loadedReplay(): ActiveReplay {
  return active(
    run(REPLAY_OFF, { type: "pick" }, startAtBar(T0 + 10 * HOUR_MS, HOUR_S), {
      type: "loaded",
      generation: 1,
      cursor: T0 + 10 * HOUR_MS,
    })
  );
}

function key(
  name: string,
  modifiers: Partial<Pick<ShortcutKeyEvent, "shiftKey" | "ctrlKey">> = {}
): ShortcutKeyEvent {
  return {
    key: name,
    code: name,
    ctrlKey: modifiers.ctrlKey ?? false,
    metaKey: false,
    altKey: false,
    shiftKey: modifiers.shiftKey ?? false,
  };
}

test("choosing the start bar can be cancelled; nothing replays meanwhile", () => {
  const picking = run(REPLAY_OFF, { type: "pick" });
  assert.deepEqual(picking, {
    status: "picking",
    speed: DEFAULT_REPLAY_SPEED,
    updateInterval: null,
    generation: 0,
  });
  assert.equal(replayCursor(picking), null);
  assert.deepEqual(run(picking, { type: "cancelPick" }), REPLAY_OFF);
});

test("a picked bar starts a paused replay that waits for the feed, with its start line", () => {
  const state = active(
    run(REPLAY_OFF, { type: "pick" }, startAtBar(T0 + 10 * HOUR_MS, HOUR_S))
  );

  assert.deepEqual(state.target, {
    generation: 1,
    timeframe: HOUR_S,
    cursor: T0 + 10 * HOUR_MS,
    updateInterval: null,
  });
  assert.equal(state.start, T0 + 10 * HOUR_MS);
  assert.equal(state.loaded, false);
  assert.equal(state.playing, false);
  assert.equal(state.speed, 1);
  assert.deepEqual(replayControls(state), {
    canStepForward: false,
    canPlay: false,
  });
  // Until the feed reports, the cursor is the latest open a revealed bar can have.
  assert.equal(replayCursor(state), T0 + 10 * HOUR_MS);
});

test("the feed's loaded bar becomes the cursor; reports of an older generation are ignored", () => {
  const started = active(
    run(REPLAY_OFF, {
      type: "start",
      point: { kind: "time", time: T0 + 10 * HOUR_MS + 30 * 60_000 },
      timeframe: HOUR_S,
    })
  );
  const loaded = active(
    run(started, { type: "loaded", generation: 1, cursor: T0 + 10 * HOUR_MS })
  );
  assert.equal(loaded.cursor, T0 + 10 * HOUR_MS);
  assert.equal(loaded.loaded, true);
  assert.deepEqual(replayControls(loaded), {
    canStepForward: true,
    canPlay: true,
  });

  const restarted = run(loaded, startAtBar(T0, HOUR_S));
  assert.equal(active(restarted).target.generation, 2);
  assert.equal(
    run(restarted, { type: "loaded", generation: 1, cursor: T0 }),
    restarted,
    "a load of the old generation"
  );
  assert.equal(
    run(restarted, {
      type: "advanced",
      generation: 1,
      cursor: T0 + 11 * HOUR_MS,
      ended: false,
    }),
    restarted,
    "a step of the old generation"
  );
  assert.equal(run(restarted, { type: "ended", generation: 1 }), restarted);
});

test("play needs the loaded bars and stops at the end of the data", () => {
  const started = run(REPLAY_OFF, startAtBar(T0, HOUR_S));
  assert.equal(active(run(started, { type: "play" })).playing, false);

  const playing = active(
    run(
      started,
      { type: "loaded", generation: 1, cursor: T0 },
      { type: "play" }
    )
  );
  assert.equal(playing.playing, true);

  const stepped = active(
    run(playing, {
      type: "advanced",
      generation: 1,
      cursor: T0 + HOUR_MS,
      ended: false,
    })
  );
  assert.equal(stepped.playing, true);
  assert.equal(stepped.cursor, T0 + HOUR_MS);

  const ended = active(
    run(stepped, {
      type: "advanced",
      generation: 1,
      cursor: T0 + 2 * HOUR_MS,
      ended: true,
    })
  );
  assert.equal(ended.playing, false);
  assert.equal(ended.ended, true);
  assert.equal(active(run(ended, { type: "play" })).playing, false);
  assert.deepEqual(replayControls(ended), {
    canStepForward: false,
    canPlay: false,
  });

  const endedByFeed = active(run(stepped, { type: "ended", generation: 1 }));
  assert.equal(endedByFeed.playing, false);
  assert.equal(endedByFeed.ended, true);
});

test("the speeds are 10x to 0.1x, 1x by default: one update per second", () => {
  assert.deepEqual(REPLAY_SPEEDS, [10, 7, 5, 3, 1, 0.5, 0.3, 0.1]);
  assert.equal(DEFAULT_REPLAY_SPEED, 1);
  assert.equal(replaySpeed(REPLAY_OFF), 1);
  assert.deepEqual(REPLAY_SPEEDS.map(replaySpeedLabel), [
    "10x",
    "7x",
    "5x",
    "3x",
    "1x",
    "0.5x",
    "0.3x",
    "0.1x",
  ]);
  assert.equal(replayStepInterval(1), 1_000);
  assert.equal(replayStepInterval(10), 100);
  assert.equal(replayStepInterval(0.5), 2_000);
  assert.equal(Math.round(replayStepInterval(0.1)), 10_000);
  for (const speed of REPLAY_SPEEDS) {
    assert.equal(replaySpeedFromValue(replaySpeedValue(speed)), speed);
  }
});

test("playing waits the step interval minus the time the last step took", () => {
  const interval = replayStepInterval(5);
  assert.equal(interval, 200);
  assert.equal(replayStepDelay(interval, 40), 160);
  assert.equal(replayStepDelay(interval, 400), 0);
});

test("a speed chosen before the start, or during a replay, stays with the next start", () => {
  const picking = run(
    REPLAY_OFF,
    { type: "pick" },
    {
      type: "setSpeed",
      speed: 0.3,
    }
  );
  const started = active(run(picking, startAtBar(T0, HOUR_S)));
  assert.equal(started.speed, 0.3);

  const faster = run(started, { type: "setSpeed", speed: 7 });
  assert.equal(active(run(faster, startAtBar(T0 + HOUR_MS, HOUR_S))).speed, 7);
});

test("a pick starts on the clicked bar; a bar in the future is ignored", () => {
  const bars = { first: T0, last: T0 + 100 * HOUR_MS };
  assert.equal(
    replayStartTime(T0 + 5 * HOUR_MS, bars, null, HOUR_S),
    T0 + 5 * HOUR_MS
  );
  assert.equal(replayStartTime(T0 + 101 * HOUR_MS, bars, null, HOUR_S), null);
  assert.equal(
    replayStartTime(T0 - 5 * HOUR_MS, bars, null, HOUR_S),
    T0,
    "before the first bar: the first bar"
  );
  assert.equal(replayStartTime(T0, null, null, HOUR_S), null);
  assert.equal(
    replayStartTime(
      T0 + 90 * HOUR_MS,
      bars,
      { start: T0, end: T0 + 50 * HOUR_MS },
      HOUR_S
    ),
    T0 + 49 * HOUR_MS,
    "a bounded source starts inside its range"
  );
});

test("Select date starts at the date, inside a backtest run, never after now", () => {
  const range = { start: T0, end: T0 + 24 * HOUR_MS };
  const now = T0 + 40 * HOUR_MS;
  assert.equal(replayDateStart(T0 - DAY_MS, range, HOUR_S, now), T0);
  assert.equal(
    replayDateStart(T0 + 30 * HOUR_MS, range, HOUR_S, now),
    T0 + 23 * HOUR_MS,
    "the open of the last bar of the run"
  );
  assert.equal(
    replayDateStart(T0 + 50 * HOUR_MS, null, HOUR_S, now),
    now,
    "a market replay never starts after now"
  );
  assert.equal(replayDateStart(T0 + HOUR_MS, null, HOUR_S, now), T0 + HOUR_MS);

  const dated = active(
    run(REPLAY_OFF, {
      type: "start",
      point: { kind: "time", time: T0 + 5 * HOUR_MS + 20 * 60_000 },
      timeframe: HOUR_S,
    })
  );
  assert.equal(dated.target.cursor, T0 + 5 * HOUR_MS + 20 * 60_000);
  assert.equal(dated.start, T0 + 5 * HOUR_MS + 20 * 60_000);
});

test("Random bar picks a loaded bar, never the newest, inside a backtest run", () => {
  const opens = [T0, T0 + HOUR_MS, T0 + 2 * HOUR_MS, T0 + 3 * HOUR_MS];
  assert.equal(
    randomReplayBar(opens, null, () => 0),
    T0
  );
  assert.equal(
    randomReplayBar(opens, null, () => 0.999_999),
    T0 + 2 * HOUR_MS,
    "the newest bar is never the start"
  );
  for (let draw = 0; draw < 1; draw += 0.05) {
    const open = randomReplayBar(opens, null, () => draw);
    assert.ok(open !== null && open < T0 + 3 * HOUR_MS);
  }
  assert.equal(
    randomReplayBar([T0], null, () => 0.5),
    null
  );
  assert.equal(
    randomReplayBar([], null, () => 0.5),
    null
  );
  assert.equal(
    randomReplayBar(
      opens,
      { start: T0 + HOUR_MS, end: T0 + 2 * HOUR_MS },
      () => 0.9
    ),
    T0 + HOUR_MS,
    "only bars of the run"
  );
});

test("choosing a new start during a replay keeps the replay until a bar is chosen", () => {
  const playing = active(
    run(loadedReplay(), { type: "play" }, { type: "setSpeed", speed: 10 })
  );
  const picking = active(run(playing, { type: "pick" }));
  assert.equal(picking.picking, true);
  assert.equal(picking.playing, false);
  assert.equal(picking.target, playing.target);

  assert.equal(active(run(picking, { type: "cancelPick" })).picking, false);

  const restarted = active(run(picking, startAtBar(T0 + 2 * HOUR_MS, HOUR_S)));
  assert.equal(restarted.picking, false);
  assert.equal(restarted.speed, 10);
  assert.deepEqual(restarted.target, {
    generation: 2,
    timeframe: HOUR_S,
    cursor: T0 + 2 * HOUR_MS,
    updateInterval: null,
  });
  assert.deepEqual(run(restarted, { type: "exit" }), REPLAY_OFF);
});

test("Jump to real-time chart shows the live chart and waits for a new start point", () => {
  const replay = active(
    run(
      loadedReplay(),
      { type: "setSpeed", speed: 3 },
      { type: "setUpdateInterval", updateInterval: MINUTE_S }
    )
  );
  const live = run(replay, { type: "jumpToRealtime" });
  assert.deepEqual(live, {
    status: "picking",
    speed: 3,
    updateInterval: MINUTE_S,
    generation: replay.target.generation,
  });
  assert.equal(replayCursor(live), null, "nothing is hidden any more");
  assert.equal(run(live, { type: "jumpToRealtime" }), live);

  const again = active(run(live, startAtBar(T0, HOUR_S)));
  assert.equal(again.target.generation, replay.target.generation + 1);
  assert.equal(again.speed, 3);
  assert.equal(again.target.updateInterval, MINUTE_S);
});

test("an update interval steps by its bars inside the chart bar; Same as chart keeps only closed chart bars", () => {
  const replay = loadedReplay();
  const minutes = active(
    run(replay, { type: "setUpdateInterval", updateInterval: MINUTE_S })
  );
  // What closed by the close of the cursor bar stays: every minute of the 10h bar.
  assert.deepEqual(minutes.target, {
    generation: 2,
    timeframe: HOUR_S,
    cursor: T0 + 11 * HOUR_MS - 60_000,
    updateInterval: MINUTE_S,
  });
  assert.equal(replayUpdateInterval(minutes), MINUTE_S);
  assert.equal(minutes.start, replay.start);

  const sameAsChart = active(
    run(
      minutes,
      {
        type: "loaded",
        generation: 2,
        cursor: T0 + 10 * HOUR_MS + 20 * 60_000,
      },
      { type: "setUpdateInterval", updateInterval: null }
    )
  );
  assert.equal(sameAsChart.target.updateInterval, null);
  // No look-ahead: the 10:00 bar has not closed by 10:21, so the chart shows the bars up to
  // 9:00 (the feed reveals the chart bars that open by 9:21).
  assert.equal(sameAsChart.target.cursor, T0 + 9 * HOUR_MS + 21 * 60_000);

  // An interval that does not divide the chart interval changes nothing.
  assert.equal(
    run(replay, { type: "setUpdateInterval", updateInterval: 7 * MINUTE_S }),
    replay
  );
});

test("the update interval chosen before the start is used when it fits the chart interval", () => {
  const picking = run(
    REPLAY_OFF,
    { type: "pick" },
    {
      type: "setUpdateInterval",
      updateInterval: 15 * MINUTE_S,
    }
  );
  assert.equal(replayUpdateInterval(picking), 15 * MINUTE_S);
  const hourly = active(run(picking, startAtBar(T0 + 10 * HOUR_MS, HOUR_S)));
  assert.equal(hourly.target.updateInterval, 15 * MINUTE_S);
  assert.equal(hourly.target.cursor, T0 + 11 * HOUR_MS - 15 * 60_000);
  assert.equal(hourly.start, T0 + 10 * HOUR_MS);

  const fiveMinutes = active(run(picking, startAtBar(T0, 5 * MINUTE_S)));
  assert.equal(fiveMinutes.target.updateInterval, null, "15m does not fit 5m");

  // A chart switch to an interval it does not fit drops it.
  const switched = active(
    run(hourly, { type: "timeframe", timeframe: 5 * MINUTE_S })
  );
  assert.equal(switched.target.updateInterval, null);
});

test("a start from another chart of the layout reveals what closed by its edge", () => {
  const follower = active(
    run(REPLAY_OFF, {
      type: "start",
      point: {
        kind: "edge",
        edge: T0 + 11 * HOUR_MS,
        marker: T0 + 10 * HOUR_MS,
      },
      timeframe: 15 * MINUTE_S,
    })
  );
  assert.equal(follower.target.cursor, T0 + 11 * HOUR_MS - 15 * 60_000);
  assert.equal(follower.start, T0 + 10 * HOUR_MS);
});

test("Continue offers the last session of this symbol and starts at its bar and interval", () => {
  const lastSession = {
    symbolKey: SYMBOL,
    timeframe: 4 * HOUR_S,
    cursorTime: T0 + 8 * HOUR_MS,
  };
  const supported = [MINUTE_S, HOUR_S, 4 * HOUR_S, DAY_S];
  const resume = replayContinue(lastSession, SYMBOL, null, supported);
  assert.deepEqual(resume, {
    timeframe: 4 * HOUR_S,
    point: { kind: "time", time: T0 + 8 * HOUR_MS },
  });
  if (resume === null) {
    throw new Error("Continue is missing");
  }
  const resumed = active(
    run(REPLAY_OFF, {
      type: "start",
      point: resume.point,
      timeframe: resume.timeframe,
    })
  );
  assert.equal(resumed.target.timeframe, 4 * HOUR_S);
  assert.equal(resumed.target.cursor, T0 + 8 * HOUR_MS);

  assert.equal(
    replayContinue(lastSession, "exchange#other-quote#swap", null, supported),
    null,
    "another symbol"
  );
  assert.equal(replayContinue(null, SYMBOL, null, supported), null);
  assert.equal(replayContinue(lastSession, "", null, supported), null);
  assert.equal(
    replayContinue(
      lastSession,
      SYMBOL,
      { start: T0, end: T0 + DAY_MS },
      supported
    ),
    null,
    "a backtest replay has no Continue"
  );
  assert.equal(
    replayContinue({ ...lastSession, timeframe: 7 }, SYMBOL, null, supported),
    null,
    "an interval the symbol cannot build"
  );
});

test("the stored session is the symbol, the chart interval and the cursor of a loaded replay", () => {
  assert.equal(replaySessionOf(REPLAY_OFF, SYMBOL), null);
  const started = run(REPLAY_OFF, startAtBar(T0, HOUR_S));
  assert.equal(replaySessionOf(started, SYMBOL), null, "not loaded yet");
  const stepped = run(
    started,
    { type: "loaded", generation: 1, cursor: T0 },
    { type: "advanced", generation: 1, cursor: T0 + HOUR_MS, ended: false }
  );
  assert.deepEqual(replaySessionOf(stepped, SYMBOL), {
    symbolKey: SYMBOL,
    timeframe: HOUR_S,
    cursorTime: T0 + HOUR_MS,
  });
  assert.equal(replaySessionOf(stepped, ""), null);
});

test("Shift+Right steps and Shift+Down plays; the plain arrows are no replay keys", () => {
  for (const apple of [false, true]) {
    assert.equal(
      replayKeyCommand(key("ArrowRight", { shiftKey: true }), apple),
      "step_forward"
    );
    assert.equal(
      replayKeyCommand(key("ArrowDown", { shiftKey: true }), apple),
      "play_pause"
    );
    assert.equal(replayKeyCommand(key("ArrowRight"), apple), null);
    assert.equal(replayKeyCommand(key("ArrowLeft"), apple), null);
    assert.equal(replayKeyCommand(key("ArrowDown"), apple), null);
    assert.equal(
      replayKeyCommand(key("ArrowLeft", { shiftKey: true }), apple),
      null,
      "no step back"
    );
  }
  assert.equal(
    replayKeyCommand(
      key("ArrowRight", { shiftKey: true, ctrlKey: true }),
      false
    ),
    null
  );
});

/** Bars of a feed loaded at `target` (the chart's init load). */
async function revealedBars(
  state: ActiveReplay,
  source: readonly KLineData[]
): Promise<number[]> {
  const feed = createReplayFeed({
    target: state.target,
    load: ({
      timeStart = 0,
      timeEnd = Number.POSITIVE_INFINITY,
    }: KLineQueryParams) =>
      Promise.resolve(
        source.filter(
          ({ timestamp }) => timestamp >= timeStart && timestamp < timeEnd
        )
      ),
    range: null,
    now: () => Date.UTC(2027, 0, 1),
    heikinAshi: false,
    getDataList: () => [],
    onLoaded: () => {},
    onAdvanced: () => {},
    onEnded: () => {},
  });
  let shown: KLineData[] = [];
  await feed.dataLoader.getBars({
    type: "init",
    timestamp: null,
    symbol: {
      ticker: "EXCHANGE#BASE-QUOTE#SWAP",
      pricePrecision: 2,
      volumePrecision: 2,
    },
    period: { type: "week", span: 1 },
    callback: (bars) => {
      shown = bars;
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  feed.dispose();
  return shown.map(({ timestamp }) => timestamp);
}

function bars(first: number, step: number, count: number): KLineData[] {
  return Array.from({ length: count }, (_, index) => ({
    timestamp: first + index * step,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
  }));
}

test("a timeframe switch keeps only the bars closed by the cursor bar's close (weekly bars open on Monday)", async () => {
  // Weekly bars open on Mondays; epoch weeks start on Thursdays.
  const mondays = bars(Date.UTC(2026, 10, 2), WEEK_MS, 8);
  const days = bars(Date.UTC(2026, 10, 2), DAY_MS, 56);
  const wednesday = Date.UTC(2026, 11, 16);

  const daily = active(
    run(REPLAY_OFF, startAtBar(wednesday, DAY_S), {
      type: "loaded",
      generation: 1,
      cursor: wednesday,
    })
  );
  const weekly = active(run(daily, { type: "timeframe", timeframe: WEEK_S }));
  assert.equal(weekly.target.generation, 2);
  assert.equal(weekly.target.timeframe, WEEK_S);
  assert.equal(weekly.loaded, false);

  const weeklyShown = await revealedBars(weekly, mondays);
  // The week of Monday 14 Dec closes on 21 Dec, after the cursor bar (16 Dec) closed: hidden.
  assert.equal(weeklyShown[weeklyShown.length - 1], Date.UTC(2026, 11, 7));
  assert.ok(weeklyShown.every((open) => open + WEEK_MS <= wednesday + DAY_MS));

  // Back to 1D from the week of 7 Dec: every day of that week, nothing after it.
  const weekOf7Dec = active(
    run(weekly, {
      type: "loaded",
      generation: 2,
      cursor: Date.UTC(2026, 11, 7),
    })
  );
  const dailyAgain = active(
    run(weekOf7Dec, { type: "timeframe", timeframe: DAY_S })
  );
  const dailyShown = await revealedBars(dailyAgain, days);
  assert.equal(dailyShown[dailyShown.length - 1], Date.UTC(2026, 11, 13));

  // The same timeframe changes nothing.
  assert.equal(
    run(dailyAgain, { type: "timeframe", timeframe: DAY_S }),
    dailyAgain
  );
});

test("a switch to a shorter timeframe reveals every bar inside the cursor bar", () => {
  const hourly = loadedReplay();
  const minutes = active(run(hourly, { type: "timeframe", timeframe: 60 }));
  assert.equal(minutes.target.cursor, T0 + 11 * HOUR_MS - 60_000);
});
