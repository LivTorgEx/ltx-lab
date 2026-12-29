import test from "node:test";
import assert from "node:assert/strict";

import { PercentageVolumeOscillator } from "./percentageVolumeOscillator";
import { BARS, round } from "./technicalsFixture.test";

test("PVO is the Price oscillator of the volume", () => {
  const indicator = new PercentageVolumeOscillator(3, 6, 3, "EMA", "EMA");
  const rows = BARS.map((bar) => indicator.next(bar.volume));
  assert.deepEqual(
    round(rows.map((row) => row.ppo)),
    [
      0, 16.66666667, 11.36363636, 23.67788462, 17.93950362, -2.12301998,
      19.76915088, 17.6524178, 3.55671019, 5.7621615, -7.27361356, -1.87999454,
      -6.52533251, -3.31887267, 12.81850182, 19.68728865, 5.29613551,
      -2.63048739, 4.60862427, 8.38963639,
    ]
  );
  assert.deepEqual(
    round(rows.map((row) => row.signal)),
    [
      0, 8.33333333, 9.84848485, 16.76318473, 17.35134418, 7.6141621,
      13.69165649, 15.67203714, 9.61437367, 7.68826758, 0.20732701, -0.83633377,
      -3.68083314, -3.4998529, 4.65932446, 12.17330656, 8.73472103, 3.05211682,
      3.83037055, 6.11000347,
    ]
  );
  assert.deepEqual(
    round(rows.map((row) => row.histogram)),
    [
      0, 8.33333333, 1.51515152, 6.91469988, 0.58815944, -9.73718208,
      6.07749439, 1.98038066, -6.05766347, -1.92610608, -7.48094057,
      -1.04366078, -2.84449937, 0.18098023, 8.15917736, 7.5139821, -3.43858552,
      -5.68260421, 0.77825372, 2.27963292,
    ]
  );
});
