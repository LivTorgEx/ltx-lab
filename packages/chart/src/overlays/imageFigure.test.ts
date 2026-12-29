import assert from "node:assert/strict";
import { test } from "node:test";
import { getFigureClass } from "klinecharts";

import { IMAGE_FIGURE_TYPE } from "../drawings/figures";
import {
  createBackgroundCache,
  drawImageFigure,
  IMAGE_FIGURE,
  overlayRepaint,
  type ImageCanvas,
  type ImageFigureAttrsWithAngle,
} from "./imageFigure";

/** A promise and the calls that settle it. */
function deferred<Value>() {
  let resolve: (value: Value) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;
  const promise = new Promise<Value>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

/** Lets the settled promises run their callbacks. */
function flush(): Promise<void> {
  return new Promise((done) => setImmediate(done));
}

test("the image figure is registered under the name the image primitives use", () => {
  assert.notEqual(getFigureClass(IMAGE_FIGURE_TYPE), null);
});

test("a value loads once; each overlay that drew without it is told once when it is ready", async () => {
  const cache = createBackgroundCache<string>();
  const pending = deferred<string>();
  let loads = 0;
  const load = () => {
    loads += 1;
    return pending.promise;
  };
  const told: string[] = [];
  const listener = (key: string) => ({
    key,
    notify: () => told.push(key),
  });
  assert.deepEqual(cache.get("a.png", load, listener("chart:1")), {
    kind: "loading",
  });
  // Painted again while it loads: the same overlay waits once; another one waits too.
  cache.get("a.png", load, listener("chart:1"));
  cache.get("a.png", load, listener("chart:2"));
  assert.equal(loads, 1);
  pending.resolve("picture");
  await flush();
  assert.deepEqual(told, ["chart:1", "chart:2"]);
  assert.deepEqual(cache.get("a.png", load, listener("chart:3")), {
    kind: "ready",
    value: "picture",
  });
  assert.equal(loads, 1);
  await flush();
  // Ready already: nobody else is told.
  assert.deepEqual(told, ["chart:1", "chart:2"]);
});

test("a value that fails stays failed and is not loaded again", async () => {
  const cache = createBackgroundCache<string>();
  const pending = deferred<string>();
  let loads = 0;
  const load = () => {
    loads += 1;
    return pending.promise;
  };
  let told = 0;
  cache.get("broken.png", load, { key: "x", notify: () => (told += 1) });
  pending.reject(new Error("404"));
  await flush();
  assert.equal(told, 1);
  assert.deepEqual(cache.get("broken.png", load, null), { kind: "failed" });
  assert.equal(loads, 1);
  // A load that throws at once fails at once; nobody is told later.
  const thrown = cache.get(
    "bad",
    () => {
      throw new Error("no loader");
    },
    { key: "y", notify: () => (told += 1) }
  );
  assert.deepEqual(thrown, { kind: "failed" });
  await flush();
  assert.equal(told, 1);
});

type Call = { name: string; args: number[]; alpha: number };

function recordingCanvas(): { ctx: ImageCanvas<string>; calls: Call[] } {
  const calls: Call[] = [];
  const ctx: ImageCanvas<string> = {
    globalAlpha: 1,
    save: () => calls.push({ name: "save", args: [], alpha: ctx.globalAlpha }),
    restore: () =>
      calls.push({ name: "restore", args: [], alpha: ctx.globalAlpha }),
    translate: (x, y) =>
      calls.push({ name: "translate", args: [x, y], alpha: ctx.globalAlpha }),
    rotate: (angle) =>
      calls.push({ name: "rotate", args: [angle], alpha: ctx.globalAlpha }),
    drawImage: (_image, x, y, width, height) =>
      calls.push({
        name: "drawImage",
        args: [x, y, width, height],
        alpha: ctx.globalAlpha,
      }),
  };
  return { ctx, calls };
}

const PICTURE = { image: "picture", width: 200, height: 100 };

test("the image figure draws the picture in its box at its opacity", () => {
  const { ctx, calls } = recordingCanvas();
  const attrs: ImageFigureAttrsWithAngle = {
    x: 10,
    y: 20,
    width: 120,
    height: 60,
    source: "a.png",
    opacity: 0.4,
  };
  drawImageFigure(ctx, attrs, PICTURE);
  assert.deepEqual(
    calls.map(({ name }) => name),
    ["save", "drawImage", "restore"]
  );
  assert.deepEqual(calls[1], {
    name: "drawImage",
    args: [10, 20, 120, 60],
    alpha: 0.4,
  });
});

test("an icon picture is turned around the centre of its box", () => {
  const { ctx, calls } = recordingCanvas();
  drawImageFigure(
    ctx,
    {
      x: 80,
      y: 60,
      width: 40,
      height: 40,
      source: "icon",
      opacity: 2,
      angle: Math.PI / 2,
    },
    PICTURE
  );
  assert.deepEqual(calls, [
    { name: "save", args: [], alpha: 1 },
    { name: "translate", args: [100, 80], alpha: 1 },
    { name: "rotate", args: [Math.PI / 2], alpha: 1 },
    { name: "drawImage", args: [-20, -20, 40, 40], alpha: 1 },
    { name: "restore", args: [], alpha: 1 },
  ]);
});

test("a picture leaves the pointer to the drawing's box under it, turned or not", () => {
  const box: ImageFigureAttrsWithAngle = {
    x: 10,
    y: 10,
    width: 100,
    height: 50,
    source: "a.png",
    opacity: 1,
  };
  const turned = { ...box, angle: Math.PI / 2 };
  assert.equal(IMAGE_FIGURE.name, IMAGE_FIGURE_TYPE);
  assert.equal(IMAGE_FIGURE.checkEventOn({ x: 60, y: 35 }, box, {}), false);
  assert.equal(IMAGE_FIGURE.checkEventOn({ x: 105, y: 35 }, box, {}), false);
  assert.equal(IMAGE_FIGURE.checkEventOn({ x: 60, y: 80 }, turned, {}), false);
});

test("a settled picture repaints the overlay that waited for it", () => {
  const overrides: { id?: string }[] = [];
  const listener = overlayRepaint(
    {
      id: "chart_1",
      overrideOverlay: (override) => {
        overrides.push(override);
        return true;
      },
    },
    "image_1"
  );
  assert.equal(listener.key, "chart_1:image_1");
  listener.notify();
  assert.deepEqual(overrides, [{ id: "image_1" }]);
});
