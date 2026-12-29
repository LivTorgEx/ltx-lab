import assert from "node:assert/strict";
import { test } from "node:test";

import { FIT_TOLERANCE, partsCutBy, type LegendLayout } from "./legendFit";

/** A legend part: its name, its box and, when it lays out parts in lines, those parts. */
type Part = { name: string; top: number; bottom: number; parts: Part[] };

function piece(name: string, top: number, bottom: number): Part {
  return { name, top, bottom, parts: [] };
}

function lines(name: string, top: number, bottom: number, parts: Part[]): Part {
  return { name, top, bottom, parts };
}

const LAYOUT: LegendLayout<Part> = {
  box: (part) =>
    part.bottom > part.top ? { top: part.top, bottom: part.bottom } : null,
  parts: (part) => part.parts,
};

function cutNames(legend: Part, limit: number): string[] {
  return partsCutBy(legend, limit, LAYOUT).map((part) => part.name);
}

/** The volume row: its name, row buttons and first value on one line, centred. */
function volumeRow(top: number): Part {
  return lines("volume row", top, top + 16, [
    lines("volume head", top, top + 16, [
      piece("Vol", top + 1, top + 15),
      piece("volume buttons", top, top + 16),
      piece("volume value", top + 1, top + 15),
    ]),
  ]);
}

/**
 * The price pane's legend at 1440: the symbol row (title and O H L C, then the change on its
 * own line), the volume row, then the collapse chevron.
 */
function wideLegend(): Part {
  return lines("legend", 4, 86, [
    lines("rows", 4, 58, [
      lines("symbol row", 4, 40, [
        piece("title", 4, 24),
        piece("O", 6, 22),
        piece("H", 6, 22),
        piece("L", 6, 22),
        piece("C", 6, 22),
        piece("change", 24, 40),
      ]),
      volumeRow(42),
    ]),
    piece("chevron", 60, 86),
  ]);
}

test("a legend that fits its pane hides nothing", () => {
  assert.deepEqual(cutNames(wideLegend(), 300), []);
  assert.deepEqual(cutNames(wideLegend(), 86), []);
  assert.deepEqual(cutNames(wideLegend(), 86 - FIT_TOLERANCE), []);
});

test("a collapsed price pane keeps the symbol row's whole lines and hides the cut volume row whole", () => {
  // 46 px: the volume row reaches 58, the chevron starts below the pane.
  assert.deepEqual(cutNames(wideLegend(), 46), ["volume row", "chevron"]);
  // Shorter still: the change line goes too, the title line with O H L C stays.
  assert.deepEqual(cutNames(wideLegend(), 30), [
    "change",
    "volume row",
    "chevron",
  ]);
});

test("a narrow symbol row keeps its lines that fit and hides each cut line whole", () => {
  // 390 px: the title, then O, H, L and C on a line each.
  const legend = lines("legend", 4, 140, [
    lines("rows", 4, 112, [
      lines("symbol row", 4, 96, [
        piece("title", 4, 24),
        piece("O", 24, 40),
        piece("H", 40, 56),
        piece("L", 56, 72),
        piece("C", 72, 88),
        piece("change", 80, 96),
      ]),
      volumeRow(96),
    ]),
    piece("chevron", 114, 140),
  ]);
  // "change" starts above C's bottom: it is on C's line and goes with it.
  assert.deepEqual(cutNames(legend, 46), [
    "H",
    "L",
    "C",
    "change",
    "volume row",
    "chevron",
  ]);
});

test("a cut line of several parts is hidden whole, even where some of its parts would fit", () => {
  const legend = lines("legend", 4, 50, [
    lines("rows", 4, 50, [
      piece("symbol row", 4, 24),
      lines("indicator row", 26, 50, [
        piece("name", 30, 44),
        piece("buttons", 26, 50),
        piece("value", 30, 44),
      ]),
    ]),
  ]);
  // The name and the value end above 46, the buttons below: the whole line goes.
  assert.deepEqual(cutNames(legend, 46), ["indicator row"]);
});

test("a wrapping item alone on its line keeps its first lines that fit", () => {
  // An indicator row in a narrow legend: its head wraps, its last value goes to the next line.
  const legend = lines("legend", 4, 76, [
    lines("rows", 4, 76, [
      piece("symbol row", 4, 24),
      lines("indicator row", 26, 76, [
        lines("indicator head", 26, 60, [
          piece("name", 26, 42),
          piece("buttons", 44, 60),
        ]),
        piece("last value", 60, 76),
      ]),
    ]),
  ]);
  assert.deepEqual(cutNames(legend, 46), ["buttons", "last value"]);
});

test("parts that take no room are left out of the lines", () => {
  const legend = lines("legend", 4, 58, [
    lines("rows", 4, 58, [
      piece("symbol row", 4, 24),
      piece("empty status rows", 26, 26),
      piece("indicator row", 26, 42),
      piece("second indicator row", 44, 58),
    ]),
  ]);
  assert.deepEqual(cutNames(legend, 46), ["second indicator row"]);
});

test("a part none of whose lines fit is hidden itself", () => {
  const legend = lines("legend", 30, 70, [
    lines("rows", 30, 70, [
      piece("symbol row", 30, 50),
      piece("indicator row", 52, 70),
    ]),
  ]);
  assert.deepEqual(cutNames(legend, 46), ["legend"]);
});
