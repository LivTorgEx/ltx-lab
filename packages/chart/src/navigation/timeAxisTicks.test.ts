import assert from "node:assert/strict";
import { test } from "node:test";

import type { AxisRange, AxisTick, Bounding, XAxisOverride } from "klinecharts";

import {
  keepTimeAxisLabelsWhole,
  wholeTimeTicks,
  type TimeTickFont,
  type TimeTickMeasure,
} from "./timeAxisTicks";

/** A label's width in these tests: 7 px a character. */
const charWidth = (text: string): number => text.length * 7;

function tick(coord: number, text: string): AxisTick {
  return { coord, value: coord * 1000, text };
}

const range: AxisRange = {
  from: 0,
  to: 100,
  realFrom: 0,
  realTo: 100,
  range: 100,
  realRange: 100,
  displayFrom: 0,
  displayTo: 100,
  displayRange: 100,
};

function axisBounding(width: number): Bounding {
  return { width, height: 22, left: 0, right: 0, top: 0, bottom: 0 };
}

test("a time-axis label cut by either end is left out; its tick and the other labels stay", () => {
  // A 1D view 704 px wide: the year label sits 11 px left of the price axis, the month label
  // 10 px right of the axis' left end; both centred labels would be cut by the axis.
  const ticks = [
    tick(10, "Nov"),
    tick(229, "15"),
    tick(388, "Dec"),
    tick(529, "15"),
    tick(693, "2027"),
  ];
  const result = wholeTimeTicks(ticks, 704, charWidth);
  assert.deepEqual(
    result.map(({ text }) => text),
    ["", "15", "Dec", "15", ""]
  );
  // Every tick keeps its place and time, so the vertical grid lines do not move.
  assert.deepEqual(
    result.map(({ coord, value }) => ({ coord, value })),
    ticks.map(({ coord, value }) => ({ coord, value }))
  );
});

test("a label that just fits at either end of the time axis stays; half a pixel more is left out", () => {
  // "2027" is 28 px wide: it fits from x 14 to x 286 on a 300 px axis.
  const kept = wholeTimeTicks(
    [tick(14, "2027"), tick(286, "2027")],
    300,
    charWidth
  );
  assert.deepEqual(
    kept.map(({ text }) => text),
    ["2027", "2027"]
  );
  const cut = wholeTimeTicks(
    [tick(13.5, "2027"), tick(286.5, "2027")],
    300,
    charWidth
  );
  assert.deepEqual(
    cut.map(({ text }) => text),
    ["", ""]
  );
});

test("a label wider than the time axis is left out; an empty label is not measured", () => {
  const measured: string[] = [];
  const result = wholeTimeTicks(
    [tick(20, "Fri 25 Dec '26"), tick(30, "")],
    40,
    (text) => {
      measured.push(text);
      return charWidth(text);
    }
  );
  assert.deepEqual(
    result.map(({ text }) => text),
    ["", ""]
  );
  assert.deepEqual(measured, ["Fri 25 Dec '26"]);
});

test("the chart's time axis leaves cut labels out in the axis' tick font of the moment", () => {
  const installed: { axis: XAxisOverride | null } = { axis: null };
  const twelve: TimeTickFont = { size: 12, weight: "normal", family: "Inter" };
  const sixteen: TimeTickFont = { size: 16, weight: "normal", family: "Inter" };
  let font = twelve;
  const fonts: TimeTickFont[] = [];
  // 0.6 of the font size a character.
  const measure: TimeTickMeasure = (text, used) => {
    fonts.push(used);
    return text.length * used.size * 0.6;
  };
  keepTimeAxisLabelsWhole(
    {
      overrideXAxis: (axis) => {
        installed.axis = axis;
      },
      getStyles: () => ({ xAxis: { tickText: font } }),
    },
    measure
  );
  const createTicks = installed.axis?.createTicks;
  assert.ok(createTicks !== undefined);
  const defaultTicks = [tick(10, "Nov"), tick(200, "15"), tick(683, "2027")];
  // At 12 px "Nov" is 21.6 px wide and needs x 10.8; "2027" is 28.8 px wide and fits up to
  // x 685.6 of a 700 px axis.
  const atTwelve = createTicks({
    range,
    bounding: axisBounding(700),
    defaultTicks,
  });
  assert.deepEqual(
    atTwelve.map(({ text }) => text),
    ["", "15", "2027"]
  );
  assert.deepEqual(fonts, [twelve, twelve, twelve]);
  // A larger tick font makes "2027" 38.4 px wide: centred at x 683 it no longer fits.
  font = sixteen;
  const atSixteen = createTicks({
    range,
    bounding: axisBounding(700),
    defaultTicks,
  });
  assert.deepEqual(
    atSixteen.map(({ text }) => text),
    ["", "15", ""]
  );
  assert.deepEqual(fonts.slice(3), [sixteen, sixteen, sixteen]);
});
