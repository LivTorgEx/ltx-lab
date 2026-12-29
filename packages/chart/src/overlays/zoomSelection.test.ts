import assert from "node:assert/strict";
import { test } from "node:test";

import { zoomPressEdgeXs, zoomSelectionFigures } from "./zoomSelection";

const COLORS = { edge: "#00f", band: "rgba(0, 0, 255, 0.15)" };

/** A fake time axis: 10 px per bar, bar `index` drawn at its centre. */
const barX = (index: number) => index * 10 + 5;

test("before the second point the zoom tool draws a line over the pane's height", () => {
  const figures = zoomSelectionFigures([30], 200, COLORS);
  assert.equal(figures.length, 1);
  assert.equal(figures[0]?.type, "line");
  assert.deepEqual(figures[0]?.attrs, {
    coordinates: [
      { x: 30, y: 0 },
      { x: 30, y: 200 },
    ],
  });
});

test("the band spans the two points in either order", () => {
  for (const xs of [
    [40, 100],
    [100, 40],
  ]) {
    const [band, ...edges] = zoomSelectionFigures(xs, 120, COLORS);
    assert.equal(band?.type, "rect");
    assert.deepEqual(band?.attrs, { x: 40, y: 0, width: 60, height: 120 });
    assert.equal(edges.length, 2);
    assert.ok([band, ...edges].every((figure) => figure?.ignoreEvent === true));
  }
});

test("before the press the zoom tool's line is on the bar under the pointer", () => {
  // The library draws the point between bars, half a bar right of the pointer.
  assert.deepEqual(
    zoomPressEdgeXs([{ dataIndex: 4.3 }], [{ x: 48, y: 0 }], barX),
    [45]
  );
});

test("a dragged zoom range spans the bars under the press and the pointer, not the path", () => {
  const points = [{ dataIndex: 7.8 }, { dataIndex: 9.5 }, { dataIndex: 2.6 }];
  const coordinates = points.map(({ dataIndex }) => ({
    x: dataIndex * 10 + 5,
    y: 0,
  }));
  assert.deepEqual(zoomPressEdgeXs(points, coordinates, barX), [75, 25]);
});

test("without the time axis the press range takes the drawn coordinates", () => {
  assert.deepEqual(
    zoomPressEdgeXs(
      [{ dataIndex: 1.5 }, { dataIndex: 3.5 }],
      [
        { x: 20, y: 0 },
        { x: 40, y: 0 },
      ],
      null
    ),
    [20, 40]
  );
});
