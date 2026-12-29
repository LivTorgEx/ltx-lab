import assert from "node:assert/strict";
import { test } from "node:test";

import { createDrawingId, type DrawingIdSource } from "./drawingId";

const UUID_V4 =
  /^drawing_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("an insecure page without randomUUID still gets a version 4 id", () => {
  const source: DrawingIdSource = {
    getRandomValues: (array) => {
      if (array instanceof Uint8Array) {
        array.fill(0xff);
      }
      return array;
    },
  };

  const id = createDrawingId(source);

  assert.match(id, UUID_V4);
  assert.equal(id, "drawing_ffffffff-ffff-4fff-bfff-ffffffffffff");
});

test("randomUUID is used where the page has it", () => {
  const id = createDrawingId(globalThis.crypto);

  assert.match(id, UUID_V4);
  assert.notEqual(id, createDrawingId(globalThis.crypto));
});
