import test from "node:test";
import assert from "node:assert/strict";

import type { Candle } from "@ltx-lab/ta";
import {
  INDICATOR_CATALOG,
  MAX_INTEGER_PARAMETER,
  createIndicatorConfig,
  findIndicator,
  getIndicatorDefinition,
  indicatorConfigKey,
  normalizeIndicatorName,
  validateIndicatorOutput,
} from "./catalog";
import type { IndicatorConfig, IndicatorName } from "./catalog";
import { calculateSeries } from "./series";

function config(name: string, parameters: number[]): IndicatorConfig {
  const result = createIndicatorConfig(name, parameters);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.config;
}

function configError(name: string, parameters: number[]): string {
  const result = createIndicatorConfig(name, parameters);
  return result.ok ? "ok" : result.error;
}

function candles(count: number): Candle[] {
  return Array.from({ length: count }, (_, index) => {
    const close = 100 + 10 * Math.sin(index / 3) + index / 10;
    return {
      timestamp: index * 60_000,
      open: close - 0.5,
      high: close + 1 + (index % 3),
      low: close - 1 - (index % 2),
      close,
      volume: 10 + (index % 5),
      qty_buy: 6,
      qty_sell: 4 + (index % 5),
    };
  });
}

test("the catalog maps exactly the QuantFlow ta.* names", () => {
  assert.deepEqual(
    INDICATOR_CATALOG.map((definition) => definition.name),
    [
      "ema",
      "rsi",
      "natr",
      "bollingerbands",
      "mfi",
      "cci",
      "stoch",
      "emacross",
      "mrc",
      "volume",
      "sar",
      "chandelierexit",
      "candle",
    ]
  );
});

test("names normalize to lowercase letters and digits", () => {
  assert.equal(normalizeIndicatorName("Bollinger_Bands"), "bollingerbands");
  assert.equal(normalizeIndicatorName("next_sar"), "nextsar");
  assert.equal(normalizeIndicatorName("nextSar"), "nextsar");
  assert.equal(findIndicator("EMA-Cross")?.name, "emacross");
  assert.equal(findIndicator("ntps"), undefined);
  assert.deepEqual(config("Bollinger_Bands", [20]), {
    name: "bollingerbands",
    parameters: [20],
  });
});

test("parameter counts are exact", () => {
  for (const [name, parameters] of [
    ["ema", [9]],
    ["rsi", [14]],
    ["natr", [14]],
    ["bollingerbands", [20]],
    ["mfi", [14]],
    ["cci", [20]],
    ["stoch", [14, 1, 3]],
    ["emacross", [9, 26]],
    ["mrc", [200]],
    ["volume", [50]],
    ["sar", [14]],
    ["sar", [14, 0.02, 0.2]],
    ["chandelierexit", [22]],
    ["chandelierexit", [22, 3]],
    ["candle", []],
  ] as const) {
    assert.equal(configError(name, [...parameters]), "ok", `${name}`);
  }

  assert.equal(
    configError("ema", []),
    "unsupported indicator configuration: ema()"
  );
  assert.equal(
    configError("ema", [9, 2]),
    "unsupported indicator configuration: ema(9, 2)"
  );
  assert.equal(
    configError("stoch", [14, 1]),
    "unsupported indicator configuration: stoch(14, 1)"
  );
  assert.equal(
    configError("sar", [14, 0.02]),
    "unsupported indicator configuration: sar(14, 0.02)"
  );
  assert.equal(
    configError("chandelierexit", []),
    "unsupported indicator configuration: chandelierexit()"
  );
  assert.equal(
    configError("candle", [1]),
    "unsupported indicator configuration: candle(1)"
  );
});

test("parameters are positive and finite", () => {
  for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(
      configError("ema", [value]),
      "indicator parameters must be positive finite numbers"
    );
  }
  // Checked before the name, as in the live bot.
  assert.equal(
    configError("nope", [0]),
    "indicator parameters must be positive finite numbers"
  );
});

test("integer parameters are whole numbers up to the cap", () => {
  assert.equal(
    configError("ema", [14.5]),
    "indicator ema requires an integer parameter at position 1"
  );
  assert.equal(
    configError("stoch", [14, 1.5, 3]),
    "indicator stoch requires an integer parameter at position 2"
  );
  assert.equal(MAX_INTEGER_PARAMETER, 2000);
  assert.equal(configError("ema", [2000]), "ok");
  assert.equal(
    configError("ema", [2001]),
    "indicator parameter exceeds the supported maximum of 2000"
  );
  assert.equal(
    configError("emacross", [9, 2001]),
    "indicator parameter exceeds the supported maximum of 2000"
  );
  // `number` parameters take fractions and have no cap.
  assert.equal(configError("chandelierexit", [22, 2.5]), "ok");
  assert.equal(configError("sar", [14, 0.5, 2500]), "ok");
});

test("SAR needs a maximum acceleration not below its step", () => {
  assert.equal(
    configError("sar", [14, 0.3, 0.2]),
    "indicator sar requires a maximum acceleration not below its step"
  );
  assert.equal(configError("sar", [14, 0.2, 0.2]), "ok");
});

test("unknown indicators are unsupported", () => {
  assert.equal(configError("ntps", []), "unsupported indicator ntps");
  assert.equal(configError("My_Custom", [3]), "unsupported indicator mycustom");
});

test("output selection is normalized and limited to declared outputs", () => {
  const nextSar = validateIndicatorOutput("sar", "next_sar");
  assert.deepEqual(nextSar, {
    ok: true,
    output: { name: "nextsar", kind: "number", nullable: false },
  });
  assert.deepEqual(validateIndicatorOutput("sar", "Uptrend"), {
    ok: true,
    output: { name: "uptrend", kind: "boolean", nullable: false },
  });
  assert.deepEqual(validateIndicatorOutput("sar", "direction"), {
    ok: true,
    output: { name: "direction", kind: "string", nullable: false },
  });
  assert.deepEqual(validateIndicatorOutput("sar", "long"), {
    ok: true,
    output: { name: "long", kind: "number", nullable: true },
  });
  assert.equal(validateIndicatorOutput("candle", "qty_buy").ok, true);
  assert.equal(validateIndicatorOutput("bollingerbands", "UPPER").ok, true);

  for (const [name, output] of [
    ["ema", "long"],
    ["rsi", "uptrend"],
    ["volume", "gain"],
    ["mrc", "cross"],
    ["candle", "quote_volume"],
  ] as const) {
    assert.deepEqual(validateIndicatorOutput(name, output), {
      ok: false,
      error: `unsupported output ${normalizeIndicatorName(output)} for indicator ${name}`,
    });
  }
});

test("every declared output is produced with its value kind", () => {
  const typical: { readonly [N in IndicatorName]: number[] } = {
    ema: [9],
    rsi: [14],
    natr: [14],
    bollingerbands: [20],
    mfi: [14],
    cci: [20],
    stoch: [14, 1, 3],
    emacross: [9, 26],
    mrc: [20],
    volume: [5],
    sar: [14, 0.02, 0.2],
    chandelierexit: [22, 3],
    candle: [],
  };
  const bars = candles(80);

  for (const definition of INDICATOR_CATALOG) {
    const series = calculateSeries(
      bars,
      config(definition.name, typical[definition.name])
    );
    const rows = series.filter((row) => row !== null);
    assert.ok(rows.length > 0, definition.name);
    const declared = definition.outputs.map((output) => output.name).sort();

    for (const row of rows) {
      assert.deepEqual(Object.keys(row).sort(), declared, definition.name);
      for (const output of definition.outputs) {
        const value = row[output.name];
        if (value === null) {
          assert.equal(output.kind, "number", definition.name);
          continue;
        }
        assert.equal(typeof value, output.kind, output.name);
      }
    }
  }
});

test("SAR outputs: the inactive side is null, direction follows uptrend", () => {
  const series = calculateSeries(candles(60), config("sar", [1]));
  let sawLong = false;
  let sawShort = false;
  for (const row of series) {
    assert.ok(row !== null);
    if (row["uptrend"] === true) {
      sawLong = true;
      assert.equal(row["direction"], "long");
      assert.equal(row["long"], row["value"]);
      assert.equal(row["short"], null);
    } else {
      sawShort = true;
      assert.equal(row["direction"], "short");
      assert.equal(row["short"], row["value"]);
      assert.equal(row["long"], null);
    }
  }
  assert.ok(sawLong && sawShort);
});

test("value aliases: bands average, stoch d, emacross difference, mrc middle", () => {
  const bars = candles(30);
  const last = <T>(items: readonly T[]): T | undefined =>
    items[items.length - 1];

  const bands = last(calculateSeries(bars, config("bollingerbands", [5])));
  assert.equal(bands?.["value"], bands?.["average"]);

  const stoch = last(calculateSeries(bars, config("stoch", [5, 2, 3])));
  assert.equal(stoch?.["value"], stoch?.["d"]);

  const cross = last(calculateSeries(bars, config("emacross", [3, 8])));
  const fast = cross?.["fast"];
  const slow = cross?.["slow"];
  assert.ok(typeof fast === "number" && typeof slow === "number");
  assert.equal(cross?.["value"], fast - slow);

  const mrc = last(calculateSeries(bars, config("mrc", [10])));
  assert.equal(mrc?.["value"], mrc?.["middle"]);
  assert.equal(mrc?.["meanline"], mrc?.["middle"]);

  const exit = last(calculateSeries(bars, config("chandelierexit", [5])));
  assert.equal(exit?.["value"], exit?.["long"]);
});

test("volume: raw bar volume and its SMA", () => {
  const bars = candles(4).map((bar, index) => ({
    ...bar,
    volume: 3 * (index + 1),
  }));
  const series = calculateSeries(bars, config("volume", [3]));
  assert.deepEqual(series, [
    null,
    null,
    { value: 9, average: 6 },
    { value: 12, average: 9 },
  ]);
});

test("candle: raw fields, no warm-up, missing side split is null", () => {
  const bar: Candle = {
    timestamp: 120_000,
    open: 10,
    high: 12,
    low: 9,
    close: 11,
    volume: 5,
  };
  assert.deepEqual(calculateSeries([bar], config("candle", [])), [
    {
      value: 11,
      open: 10,
      high: 12,
      low: 9,
      close: 11,
      volume: 5,
      qtybuy: null,
      qtysell: null,
      time: 120_000,
    },
  ]);
  const split = calculateSeries(
    [{ ...bar, qty_buy: 2, qty_sell: 3 }],
    config("candle", [])
  );
  assert.equal(split[0]?.["qtybuy"], 2);
  assert.equal(split[0]?.["qtysell"], 3);
});

test("chart panes", () => {
  const main = INDICATOR_CATALOG.filter(
    (definition) => definition.pane === "main"
  ).map((definition) => definition.name);
  assert.deepEqual(main, [
    "ema",
    "bollingerbands",
    "mrc",
    "sar",
    "chandelierexit",
    "candle",
  ]);
  assert.equal(getIndicatorDefinition("rsi").pane, "sub");
});

test("config keys identify the calculation", () => {
  assert.equal(
    indicatorConfigKey(config("SAR", [14, 0.02, 0.2])),
    "sar(14,0.02,0.2)"
  );
  assert.equal(indicatorConfigKey(config("candle", [])), "candle()");
});
