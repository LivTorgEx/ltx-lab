import test from "node:test";
import assert from "node:assert/strict";

import { VolumeIndex } from "./volumeIndex";
import { BARS, round } from "./technicalsFixture.test";

test("NVI moves with the close on bars of falling volume", () => {
  const indicator = new VolumeIndex("negative", 3);
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(
    round(rows.map((row) => row.index)),
    [
      1000, 1000, 1181.81818182, 1181.81818182, 1477.27272727, 1378.78787879,
      1378.78787879, 1551.13636364, 1464.96212121, 1464.96212121, 1387.85885167,
      1387.85885167, 1301.11767344, 1301.11767344, 1301.11767344, 1301.11767344,
      1177.20170455, 1115.2437201, 1115.2437201, 1115.2437201,
    ]
  );
  assert.deepEqual(
    round(rows.map((row) => row.ema)),
    [
      1000, 1000, 1090.90909091, 1136.36363636, 1306.81818182, 1342.8030303,
      1360.79545455, 1455.96590909, 1460.46401515, 1462.71306818, 1425.28595993,
      1406.5724058, 1353.84503962, 1327.48135653, 1314.29951499, 1307.70859422,
      1242.45514938, 1178.84943474, 1147.04657742, 1131.14514876,
    ]
  );
});

test("PVI moves with the close on bars of rising volume", () => {
  const indicator = new VolumeIndex("positive", 3);
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(
    round(rows.map((row) => row.index)),
    [
      1000, 1100, 1100, 1015.38461538, 1015.38461538, 1015.38461538,
      1160.43956044, 1160.43956044, 1160.43956044, 1296.96186167, 1296.96186167,
      1152.85498815, 1152.85498815, 1306.56898657, 1537.1399842, 1613.99698341,
      1613.99698341, 1613.99698341, 1972.66297972, 2062.3294788,
    ]
  );
});
