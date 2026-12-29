import assert from "node:assert/strict";
import { test } from "node:test";

import { afterPaintQueue, type AfterPaintHost } from "./afterPaint";

/** A browser's frames and timers, run by hand: `frame()` paints, `timers()` runs the due timers. */
function fakeBrowser() {
  let frames: (() => void)[] = [];
  let timers: (() => void)[] = [];
  const host: AfterPaintHost = {
    requestFrame: (callback) => {
      frames.push(callback);
    },
    setTimer: (callback) => {
      timers.push(callback);
    },
  };
  return {
    host,
    frame() {
      const due = frames;
      frames = [];
      due.forEach((callback) => callback());
    },
    timers() {
      const due = timers;
      timers = [];
      due.forEach((callback) => callback());
    },
    pending: () => ({ frames: frames.length, timers: timers.length }),
  };
}

test("steps that wait together run one per painted frame, in the order queued", () => {
  const browser = fakeBrowser();
  const queue = afterPaintQueue(browser.host);
  const ran: string[] = [];
  queue(() => ran.push("layers"));
  queue(() => ran.push("result view"));
  queue(() => ran.push("equity plot"));

  // Nothing runs before the frame, nor in the frame callback: a step runs in a task after it.
  assert.deepEqual(ran, []);
  browser.frame();
  assert.deepEqual(ran, []);
  browser.timers();
  assert.deepEqual(ran, ["layers"]);
  // The next step waits for the next painted frame.
  browser.timers();
  assert.deepEqual(ran, ["layers"]);
  browser.frame();
  browser.timers();
  assert.deepEqual(ran, ["layers", "result view"]);
  browser.frame();
  browser.timers();
  assert.deepEqual(ran, ["layers", "result view", "equity plot"]);
  assert.deepEqual(browser.pending(), { frames: 0, timers: 0 });
});

test("a dropped step never runs, and the step after it takes its turn", () => {
  const browser = fakeBrowser();
  const queue = afterPaintQueue(browser.host);
  const ran: string[] = [];
  const dropLayers = queue(() => ran.push("layers"));
  const dropResult = queue(() => ran.push("result view"));
  dropLayers();
  dropLayers();

  browser.frame();
  browser.timers();
  assert.deepEqual(ran, ["result view"]);
  // Dropping a step that ran changes nothing.
  dropResult();
  browser.frame();
  browser.timers();
  assert.deepEqual(ran, ["result view"]);
  assert.deepEqual(browser.pending(), { frames: 0, timers: 0 });
});

test("a step queued after the queue ran empty waits for a new painted frame", () => {
  const browser = fakeBrowser();
  const queue = afterPaintQueue(browser.host);
  const ran: string[] = [];
  queue(() => ran.push("first run"));
  browser.frame();
  browser.timers();
  assert.deepEqual(browser.pending(), { frames: 0, timers: 0 });

  queue(() => ran.push("second run"));
  assert.deepEqual(browser.pending(), { frames: 1, timers: 0 });
  browser.timers();
  assert.deepEqual(ran, ["first run"]);
  browser.frame();
  browser.timers();
  assert.deepEqual(ran, ["first run", "second run"]);
});

test("a step queued by a running step waits for the next painted frame", () => {
  const browser = fakeBrowser();
  const queue = afterPaintQueue(browser.host);
  const ran: string[] = [];
  queue(() => {
    ran.push("result view");
    queue(() => ran.push("equity plot"));
  });

  browser.frame();
  browser.timers();
  browser.timers();
  assert.deepEqual(ran, ["result view"]);
  browser.frame();
  browser.timers();
  assert.deepEqual(ran, ["result view", "equity plot"]);
});

test("a step that throws does not stop the steps after it", () => {
  const browser = fakeBrowser();
  const queue = afterPaintQueue(browser.host);
  const ran: string[] = [];
  queue(() => {
    throw new Error("render failed");
  });
  queue(() => ran.push("next"));

  browser.frame();
  assert.throws(() => browser.timers(), /render failed/);
  browser.frame();
  browser.timers();
  assert.deepEqual(ran, ["next"]);
});
