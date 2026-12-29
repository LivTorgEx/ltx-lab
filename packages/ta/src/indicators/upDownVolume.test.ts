import test from "node:test";
import assert from "node:assert/strict";

import { UpDownVolume } from "./upDownVolume";
import { BARS } from "./technicalsFixture.test";

test("bars without the taker split are up or down volume by priceCalc", () => {
  const indicator = new UpDownVolume();
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(
    rows.map((row) => row.up),
    [
      100, 200, 150, 0, 250, 0, 400, 350, 0, 300, 0, 0, 0, 220, 400, 500, 0, 0,
      380, 420,
    ]
  );
  assert.deepEqual(
    rows.map((row) => row.down),
    [
      0, 0, 0, -300, 0, -100, 0, 0, -200, 0, -150, -250, -180, 0, 0, 0, -260,
      -240, 0, 0,
    ]
  );
  assert.deepEqual(
    rows.map((row) => row.delta),
    [
      100, 200, 150, -300, 250, -100, 400, 350, -200, 300, -150, -250, -180,
      220, 400, 500, -260, -240, 380, 420,
    ]
  );
});

test("the taker split is the up and down volume", () => {
  const indicator = new UpDownVolume();
  const row = indicator.next({
    open: 10,
    close: 9,
    volume: 5,
    qty_buy: 3,
    qty_sell: 2,
  });
  const rows = [row];
  assert.deepEqual(
    rows.map((row) => row.up),
    [3]
  );
  assert.deepEqual(
    rows.map((row) => row.down),
    [-2]
  );
  assert.deepEqual(
    rows.map((row) => row.delta),
    [1]
  );
});

test("an unchanged bar keeps the previous side", () => {
  const indicator = new UpDownVolume();
  indicator.next({ open: 10, close: 9, volume: 5 });
  const rows = [indicator.next({ open: 9, close: 9, volume: 4 })];
  assert.deepEqual(
    rows.map((row) => row.delta),
    [-4]
  );
});
