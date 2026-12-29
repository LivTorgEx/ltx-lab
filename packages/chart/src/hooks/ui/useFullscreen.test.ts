import assert from "node:assert/strict";
import { test } from "node:test";

import type { KLineChartNotice } from "../../types/client/notice";
import {
  FULLSCREEN_UNAVAILABLE,
  fullscreenController,
  type FullscreenDocument,
} from "./useFullscreen";

/** A document whose fullscreen request is granted or refused, as a browser decides. */
function fakeDocument(granted: boolean) {
  let fullscreenElement: object | null = null;
  const root = {};
  const listeners = new Set<() => void>();
  const change = (element: object | null) => {
    fullscreenElement = element;
    listeners.forEach((listener) => listener());
  };
  const document: FullscreenDocument = {
    get fullscreenElement() {
      return fullscreenElement;
    },
    documentElement: {
      requestFullscreen: () => {
        if (!granted) {
          return Promise.reject(new Error("Permissions check failed"));
        }
        change(root);
        return Promise.resolve();
      },
    },
    exitFullscreen: () => {
      change(null);
      return Promise.resolve();
    },
    addEventListener: (_type, listener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type, listener) => {
      listeners.delete(listener);
    },
  };
  return { document, change, listeners };
}

test("a refused fullscreen request sends a notice and leaves fullscreen mode off", async () => {
  const { document } = fakeDocument(false);
  const notices: KLineChartNotice[] = [];
  const controller = fullscreenController(
    () => document,
    (notice) => notices.push(notice)
  );
  let renders = 0;
  controller.subscribe(() => {
    renders += 1;
  });
  await controller.toggle();
  assert.equal(controller.isActive(), false);
  assert.equal(renders, 0);
  assert.deepEqual(notices, [
    {
      kind: "failed",
      message: FULLSCREEN_UNAVAILABLE,
      error: "Permissions check failed",
    },
  ]);
});

test("a granted request turns fullscreen mode on; toggling again leaves fullscreen", async () => {
  const { document } = fakeDocument(true);
  const notices: KLineChartNotice[] = [];
  const controller = fullscreenController(
    () => document,
    (notice) => notices.push(notice)
  );
  controller.subscribe(() => undefined);
  await controller.toggle();
  assert.equal(controller.isActive(), true);
  assert.notEqual(document.fullscreenElement, null);
  await controller.toggle();
  assert.equal(controller.isActive(), false);
  assert.equal(document.fullscreenElement, null);
  assert.deepEqual(notices, []);
});

test("leaving fullscreen with Esc turns fullscreen mode off", async () => {
  const { document, change, listeners } = fakeDocument(true);
  const controller = fullscreenController(
    () => document,
    () => undefined
  );
  const unsubscribe = controller.subscribe(() => undefined);
  await controller.toggle();
  assert.equal(controller.isActive(), true);
  // The browser leaves fullscreen on Esc and sends `fullscreenchange`.
  change(null);
  assert.equal(controller.isActive(), false);
  unsubscribe();
  assert.equal(listeners.size, 0);
});
