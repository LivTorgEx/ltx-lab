import test from "node:test";
import assert from "node:assert/strict";

import { formatParseError, lineColumn } from "./errors";

test("formatParseError matches the live error text", () => {
  assert.equal(
    formatParseError({ message: "unexpected character", offset: 5 }),
    "unexpected character at byte 5"
  );
});

test("lineColumn maps byte offsets to lines and columns", () => {
  const source = "ab\ncd\n\nef";
  assert.deepEqual(lineColumn(source, 0), { line: 1, column: 1, index: 0 });
  assert.deepEqual(lineColumn(source, 2), { line: 1, column: 3, index: 2 });
  assert.deepEqual(lineColumn(source, 3), { line: 2, column: 1, index: 3 });
  assert.deepEqual(lineColumn(source, 4), { line: 2, column: 2, index: 4 });
  assert.deepEqual(lineColumn(source, 6), { line: 3, column: 1, index: 6 });
  assert.deepEqual(lineColumn(source, 7), { line: 4, column: 1, index: 7 });
  // Past the end: the end of the source.
  assert.deepEqual(lineColumn(source, 100), { line: 4, column: 3, index: 9 });
});

test("lineColumn counts code points for columns and UTF-16 units for index", () => {
  // "€" is 3 bytes and 1 UTF-16 unit; "😀" is 4 bytes and 2 UTF-16 units.
  const source = "€😀x\n€y";
  assert.deepEqual(lineColumn(source, 3), { line: 1, column: 2, index: 1 });
  assert.deepEqual(lineColumn(source, 7), { line: 1, column: 3, index: 3 });
  assert.deepEqual(lineColumn(source, 9), { line: 2, column: 1, index: 5 });
  assert.deepEqual(lineColumn(source, 12), { line: 2, column: 2, index: 6 });
  // An offset inside a multi-byte character points at that character.
  assert.deepEqual(lineColumn(source, 1), { line: 1, column: 1, index: 0 });
  assert.deepEqual(lineColumn(source, 5), { line: 1, column: 2, index: 1 });
});
