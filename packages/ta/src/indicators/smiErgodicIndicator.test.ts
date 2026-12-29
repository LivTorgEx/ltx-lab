import test from "node:test";
import assert from "node:assert/strict";

import { SmiErgodicIndicator } from "./smiErgodicIndicator";
import { BARS, round, U } from "./technicalsFixture.test";

test("SMI ergodic is the TSI ratio with its EMA signal and oscillator", () => {
  const indicator = new SmiErgodicIndicator(6, 3, 3);
  const rows = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(rows.map((row) => row.smi)), [
    U,
    1,
    1,
    0.75652174,
    0.75995966,
    0.59091709,
    0.60984255,
    0.68309632,
    0.55820805,
    0.59021084,
    0.45590297,
    0.14526203,
    -0.07597269,
    0.0403028,
    0.3063266,
    0.44776856,
    0.26538612,
    0.0890902,
    0.29680651,
    0.41278872,
  ]);
  assert.deepEqual(round(rows.map((row) => row.signal)), [
    U,
    1,
    1,
    0.87826087,
    0.81911026,
    0.70501368,
    0.65742812,
    0.67026222,
    0.61423513,
    0.60222299,
    0.52906298,
    0.3371625,
    0.13059491,
    0.08544885,
    0.19588773,
    0.32182814,
    0.29360713,
    0.19134867,
    0.24407759,
    0.32843315,
  ]);
  assert.deepEqual(round(rows.map((row) => row.oscillator)), [
    U,
    0,
    0,
    -0.12173913,
    -0.05915061,
    -0.11409659,
    -0.04758556,
    0.0128341,
    -0.05602709,
    -0.01201214,
    -0.07316001,
    -0.19190048,
    -0.2065676,
    -0.04514605,
    0.11043887,
    0.12594042,
    -0.02822101,
    -0.10225847,
    0.05272892,
    0.08435556,
  ]);
});
