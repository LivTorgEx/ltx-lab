import assert from "node:assert/strict";
import { test } from "node:test";

import { nextLabelsWidth } from "./useLabelsFit";

test("a toolbar that fits keeps its labels", () => {
  assert.equal(
    nextLabelsWidth(null, { scrollWidth: 800, clientWidth: 800 }),
    null
  );
  assert.equal(
    nextLabelsWidth(null, { scrollWidth: 700, clientWidth: 900 }),
    null
  );
});

test("a toolbar that overflows with its labels hides them and keeps the width they need", () => {
  assert.equal(
    nextLabelsWidth(null, { scrollWidth: 994, clientWidth: 823 }),
    994
  );
});

test("without labels the toolbar stays icon-only until it is as wide as the labels need", () => {
  // The icons fit now: the row no longer overflows, but it is still narrower than 994.
  assert.equal(
    nextLabelsWidth(994, { scrollWidth: 823, clientWidth: 823 }),
    994
  );
  assert.equal(
    nextLabelsWidth(994, { scrollWidth: 993, clientWidth: 993 }),
    994
  );
  // Wide enough for the labels again: they show.
  assert.equal(
    nextLabelsWidth(994, { scrollWidth: 994, clientWidth: 994 }),
    null
  );
  assert.equal(
    nextLabelsWidth(994, { scrollWidth: 1200, clientWidth: 1200 }),
    null
  );
});

test("a toolbar that overflows even with icons only stays icon-only", () => {
  assert.equal(
    nextLabelsWidth(994, { scrollWidth: 700, clientWidth: 390 }),
    994
  );
});
