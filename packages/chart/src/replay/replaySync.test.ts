import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import type { KLineQueryParams } from "../data/klineQuery";
import { createReplayFeed, type ReplayFeed } from "./replayDataLoader";
import { replayBarEnd } from "./replayIntervals";
import {
  createReplaySyncHub,
  replaySyncAvailable,
  replaySyncHub,
  type ReplaySyncEvent,
} from "./replaySync";

const MINUTE_S = 60;
const HOUR_S = 3_600;
const T0 = Date.UTC(2026, 11, 1);
const at = (minutes: number) => T0 + minutes * 60_000;
const SYMBOL = {
  ticker: "EXCHANGE#BASE-QUOTE#SWAP",
  pricePrecision: 2,
  volumePrecision: 2,
};

function bars(step: number, count: number): KLineData[] {
  return Array.from({ length: count }, (_, index) => ({
    timestamp: T0 + index * step * 1_000,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
  }));
}

/** One chart of the layout: a replay feed on a stand-in for the klinecharts store. */
function mountChart(timeframe: number, cursor: number, source: KLineData[]) {
  let data: KLineData[] = [];
  const cursors: number[] = [];
  let onStep: (cursor: number) => void = () => {};
  const feed: ReplayFeed = createReplayFeed({
    target: { generation: 1, timeframe, cursor, updateInterval: null },
    load: ({
      timeStart = Number.NEGATIVE_INFINITY,
      timeEnd = Number.POSITIVE_INFINITY,
      limit,
    }: KLineQueryParams) => {
      const inWindow = source.filter(
        ({ timestamp }) => timestamp >= timeStart && timestamp < timeEnd
      );
      return Promise.resolve(
        inWindow.slice(
          Math.max(0, inWindow.length - (limit ?? inWindow.length))
        )
      );
    },
    range: null,
    now: () => at(100_000),
    heikinAshi: false,
    getDataList: () => data,
    onLoaded: () => {},
    onAdvanced: (_generation, revealed) => {
      cursors.push(revealed);
      onStep(revealed);
    },
    onEnded: () => {},
  });
  void feed.dataLoader.getBars({
    type: "init",
    timestamp: null,
    symbol: SYMBOL,
    period: { type: "minute", span: 1 },
    callback: (loaded) => {
      data = loaded;
      feed.dataLoader.subscribeBar?.({
        symbol: SYMBOL,
        period: { type: "minute", span: 1 },
        callback: (bar) => {
          const last = data[data.length - 1];
          data =
            last !== undefined && last.timestamp === bar.timestamp
              ? [...data.slice(0, -1), bar]
              : [...data, bar];
        },
      });
    },
  });
  return {
    feed,
    cursors,
    last: () => data[data.length - 1]?.timestamp,
    onStep: (listener: (cursor: number) => void) => {
      onStep = listener;
    },
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("the mode is shared by the layout's charts; events reach the others only on All charts", () => {
  const hub = createReplaySyncHub();
  assert.equal(hub.mode(), "current_chart");
  const received: [string, ReplaySyncEvent][] = [];
  const leaveA = hub.join("a", (event) => received.push(["a", event]));
  hub.join("b", (event) => received.push(["b", event]));
  let changes = 0;
  const unsubscribe = hub.subscribe(() => {
    changes += 1;
  });

  hub.publish("a", { type: "drive" });
  assert.deepEqual(received, [], "Current chart: nothing reaches the others");

  hub.setMode("all_charts");
  hub.setMode("all_charts");
  assert.equal(changes, 1);
  hub.publish("a", { type: "advance", edge: at(60) });
  assert.deepEqual(received, [["b", { type: "advance", edge: at(60) }]]);

  leaveA();
  hub.publish("b", { type: "exit" });
  assert.equal(received.length, 1, "a left the layout");
  assert.equal(changes, 2, "the mode change and a's leave");
  unsubscribe();
  hub.setMode("current_chart");
  assert.equal(changes, 2);

  assert.equal(replaySyncHub("layout-1"), replaySyncHub("layout-1"));
  assert.notEqual(replaySyncHub("layout-1"), replaySyncHub("layout-2"));
});

test("Replay on is offered only while the layout holds another chart", () => {
  assert.equal(replaySyncAvailable(null), false, "a chart without a layout");
  const hub = createReplaySyncHub();
  let changes = 0;
  hub.subscribe(() => {
    changes += 1;
  });

  const leaveFirst = hub.join("first", () => {});
  assert.equal(replaySyncAvailable(hub), false, "one chart: nothing to sync");
  const leaveSecond = hub.join("second", () => {});
  assert.equal(replaySyncAvailable(hub), true, "a second chart was added");

  hub.setMode("all_charts");
  leaveSecond();
  leaveSecond();
  assert.equal(hub.chartCount(), 1, "a repeated leave changes nothing");
  assert.equal(replaySyncAvailable(hub), false, "the second chart closed");
  assert.equal(changes, 4, "both joins, the mode change and one leave");

  hub.join("second", () => {});
  assert.equal(replaySyncAvailable(hub), true, "added again");
  assert.equal(hub.mode(), "all_charts", "the layout keeps its choice");
  leaveFirst();
  assert.equal(replaySyncAvailable(hub), false);
});

test("two charts of one layout on All charts step together", async () => {
  const hub = createReplaySyncHub();
  hub.setMode("all_charts");
  // The driver shows 1h bars, the follower 15m bars of the same symbol.
  const driver = mountChart(HOUR_S, at(600), bars(HOUR_S, 48));
  const follower = mountChart(
    15 * MINUTE_S,
    replayBarEnd(at(600), HOUR_S) - 15 * 60_000,
    bars(15 * MINUTE_S, 48 * 4)
  );
  hub.join("follower", (event) => {
    if (event.type === "advance") {
      follower.feed.advanceTo(event.edge);
    }
  });
  driver.onStep((cursor) =>
    hub.publish("driver", {
      type: "advance",
      edge: replayBarEnd(cursor, HOUR_S),
    })
  );
  await settle();
  assert.equal(driver.last(), at(600));
  assert.equal(follower.last(), at(645), "every quarter of the 10:00 hour");

  assert.equal(driver.feed.step(), "stepped");
  assert.equal(driver.last(), at(660));
  assert.equal(follower.last(), at(705), "the quarters of the 11:00 hour");
  assert.deepEqual(follower.cursors, [at(660), at(675), at(690), at(705)]);

  driver.feed.step();
  driver.feed.step();
  assert.equal(driver.last(), at(780));
  assert.equal(follower.last(), at(825));

  // Current chart: the follower stays where it is.
  hub.setMode("current_chart");
  driver.feed.step();
  assert.equal(driver.last(), at(840));
  assert.equal(follower.last(), at(825));
});
