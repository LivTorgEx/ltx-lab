import test from "node:test";
import assert from "node:assert/strict";

import { Decimal, DecimalError } from "./decimal";
import type { RoundingStrategy } from "./decimal";

function d(text: string): Decimal {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(`test input ${text} does not parse: ${parsed.message}`);
  }
  return parsed.value;
}

function text(value: Decimal | null): string | null {
  return value === null ? null : value.toString();
}

function parseError(result: ReturnType<typeof Decimal.parse>): string | null {
  return result.ok ? null : result.message;
}

function parsed(result: ReturnType<typeof Decimal.parse>): string | null {
  return result.ok ? result.value.toString() : null;
}

test("toString keeps the scale", () => {
  assert.equal(d("1.50").toString(), "1.50");
  assert.equal(d("0.00").toString(), "0.00");
  assert.equal(d("-0.001").toString(), "-0.001");
  assert.equal(d("100").toString(), "100");
  assert.equal(d(".5").toString(), "0.5");
  assert.equal(d("5.").toString(), "5");
  assert.equal(new Decimal(BigInt(5), 3).toString(), "0.005");
  assert.equal(new Decimal(BigInt(-12345), 2).toString(), "-123.45");
  assert.equal(Decimal.MAX.toString(), "79228162514264337593543950335");
  assert.equal(JSON.stringify({ amount: d("2.500") }), '{"amount":"2.500"}');
});

test("add aligns scales and rescales to fit 96 bits (rust_decimal vectors)", () => {
  const cases: ReadonlyArray<readonly [string, string, string]> = [
    ["0", "0", "0"],
    ["0", "-0", "0"],
    ["2", "3", "5"],
    ["2454495034", "3451204593", "5905699627"],
    ["24544.95034", ".3451204593", "24545.2954604593"],
    [".1", ".1", "0.2"],
    [".10", ".1", "0.20"],
    [".1", "-.1", "0.0"],
    ["0", "1.001", "1.001"],
    ["2", "-3", "-1"],
    ["-2", "3", "1"],
    ["-2", "-3", "-5"],
    ["1.234", "2.4567", "3.6907"],
    [
      "11.815126050420168067226890757",
      "0.6386554621848739495798319328",
      "12.453781512605042016806722690",
    ],
    [
      "-11.815126050420168067226890757",
      "0.6386554621848739495798319328",
      "-11.176470588235294117647058824",
    ],
    [
      "11815126050420168067226890757",
      "0.4386554621848739495798319328",
      "11815126050420168067226890757",
    ],
    [
      "0.0872727272727272727272727272",
      "843.65000000",
      "843.7372727272727272727272727",
    ],
    ["7314.6229858868828353570724702", "1000", "8314.622985886882835357072470"],
    [
      "108053.27500000000000000000000",
      "0.00000000000000000000000",
      "108053.27500000000000000000000",
    ],
    [
      "108053.27500000000000000000000",
      "0.000000000000000000000001",
      "108053.27500000000000000000000",
    ],
    [
      "108053.27500000000000000000000",
      "0.000000000000000000000005",
      "108053.27500000000000000000000",
    ],
    [
      "8097370036018690744.2590371109596744091",
      "3807285637671831400.15346897797550749555",
      "11904655673690522144.412506089",
    ],
  ];
  for (const [left, right, expected] of cases) {
    assert.equal(
      d(left).add(d(right)).toString(),
      expected,
      `${left}+${right}`
    );
    assert.equal(
      d(right).add(d(left)).toString(),
      expected,
      `${right}+${left}`
    );
  }
});

test("a zero operand returns the other operand unchanged", () => {
  assert.equal(d("1.5").add(d("0.00")).toString(), "1.5");
  assert.equal(d("0.00").add(d("1.5")).toString(), "1.5");
  assert.equal(d("0.00").sub(d("1.5")).toString(), "-1.5");
  assert.equal(d("0").add(d("0.00")).toString(), "0.00");
});

test("sub (rust_decimal vectors)", () => {
  const cases: ReadonlyArray<readonly [string, string, string]> = [
    ["2", "3", "-1"],
    ["3451204593", "2323322332", "1127882261"],
    ["24544.95034", ".3451204593", "24544.6052195407"],
    [".1", ".1", "0.0"],
    [".1", "-.1", "0.2"],
    ["1.001", "0", "1.001"],
    ["-2", "-3", "1"],
    ["1.234", "2.4567", "-1.2227"],
    ["844.13000000", "843.65000000", "0.48000000"],
    ["79228162514264337593543950335", "79228162514264337593543950335", "0"],
    ["79228162514264337593543950334", "79228162514264337593543950335", "-1"],
    ["1", "4951760157141521099596496895", "-4951760157141521099596496894"],
  ];
  for (const [left, right, expected] of cases) {
    assert.equal(
      d(left).sub(d(right)).toString(),
      expected,
      `${left}-${right}`
    );
  }
});

test("add and sub overflow only when no fractional digit is left", () => {
  assert.equal(Decimal.MAX.checkedAdd(Decimal.ONE), null);
  assert.equal(Decimal.MIN.checkedSub(Decimal.ONE), null);
  assert.equal(Decimal.MAX.checkedAdd(d("0.5")), null);
  assert.equal(
    text(Decimal.MAX.checkedAdd(d("0.4"))),
    "79228162514264337593543950335"
  );
  assert.throws(
    () => Decimal.MAX.add(Decimal.ONE),
    (error: Error) =>
      error instanceof DecimalError &&
      error.kind === "overflow" &&
      error.message === "numeric result overflowed"
  );
});

test("mul adds scales and rounds half-to-even past 28 digits", () => {
  const cases: ReadonlyArray<readonly [string, string, string]> = [
    ["2", "3", "6"],
    ["2454495034", "3451204593", "8470964534836491162"],
    ["24544.95034", ".3451204593", "8470.964534836491162"],
    [".1", ".1", "0.01"],
    ["0", "1.001", "0"],
    ["2", "-3", "-6"],
    ["-2", "-3", "6"],
    ["1", "2.01", "2.01"],
    ["1.0", "2.01", "2.010"],
    [
      "0.00000000000000001",
      "0.00000000000000001",
      "0.0000000000000000000000000000",
    ],
    ["0.0000000000000000000000000001", "0.0000000000000000000000000001", "0"],
    [
      "0.6386554621848739495798319328",
      "11.815126050420168067226890757",
      "7.5457947885036367488171739292",
    ],
    [
      "2123456789012345678901234567.8",
      "11.815126050420168067226890757",
      "25088909624801327937270048761",
    ],
    [
      "2.1234567890123456789012345678",
      "2.1234567890123456789012345678",
      "4.5090687348026215523554336227",
    ],
    [
      "0.48000000",
      "0.1818181818181818181818181818",
      "0.0872727272727272727272727273",
    ],
  ];
  for (const [left, right, expected] of cases) {
    assert.equal(
      d(left).mul(d(right)).toString(),
      expected,
      `${left}*${right}`
    );
    assert.equal(
      d(right).mul(d(left)).toString(),
      expected,
      `${right}*${left}`
    );
  }
});

test("mul overflow", () => {
  assert.equal(
    d("2000000000000000000001").checkedMul(d("3000000000000000000001")),
    null
  );
  assert.throws(
    () => d("2000000000000000000001").mul(d("3000000000000000000001")),
    DecimalError
  );
});

test("div produces 28 digits and rounds half-to-even (rust_decimal vectors)", () => {
  const cases: ReadonlyArray<readonly [string, string, string]> = [
    ["6", "3", "2"],
    ["10", "2", "5"],
    ["2.2", "1.1", "2"],
    ["-2.2", "-1.1", "2"],
    ["12.88", "5.6", "2.3"],
    ["1023427554493", "43432632", "23563.562864276795382789603909"],
    ["10000", "3", "3333.3333333333333333333333333"],
    ["2", "3", "0.6666666666666666666666666667"],
    ["1", "3", "0.3333333333333333333333333333"],
    ["-2", "3", "-0.6666666666666666666666666667"],
    ["2", "-3", "-0.6666666666666666666666666667"],
    ["-2", "-3", "0.6666666666666666666666666667"],
    ["1234.5678", "0.1234567890123456", "9999.99926999999982999953127"],
    ["1234.567890123456789012345678", "1.234567890123456789012345678", "1000"],
    [
      "32.91625929004387114334488",
      "3.27629537",
      "10.046792359274942644546996384",
    ],
    ["5000", "1000.26957490549", "4.9986524887277738570721416846"],
    ["6142.6941216127122745222131114", "2", "3071.3470608063561372611065557"],
    [
      "3071.3470608063561372611065557",
      "1228.87000756",
      "2.4993262443638869285360708423",
    ],
    [
      "590.3274854004009467754255123",
      "53.68997202826239",
      "10.995116277759516850521689988",
    ],
    ["0.19", "1.19", "0.1596638655462184873949579832"],
  ];
  for (const [left, right, expected] of cases) {
    assert.equal(
      d(left).div(d(right)).toString(),
      expected,
      `${left}/${right}`
    );
  }
});

test("div scale: exact quotients keep the scale difference", () => {
  assert.equal(d("1.50").div(Decimal.ONE).toString(), "1.50");
  assert.equal(d("10").div(d("0.5")).toString(), "20");
  assert.equal(d("0").div(d("0.5")).toString(), "0");
});

test("div trims trailing zeros the way rust_decimal 1.43 unscale does", () => {
  // unscale removes a 10^8 group only when the low 32 bits are zero, then at
  // most one 10^4, one 10^2 and one 10^1 step.
  assert.equal(d("1").div(d("8")).toString(), "0.125");
  assert.equal(d("1").div(d("4")).toString(), "0.25");
  assert.equal(d("1").div(d("2")).toString(), "0.50");
  assert.equal(d("1").div(d("10")).toString(), "0.10");
  assert.equal(d("3").div(d("2")).toString(), "1.50");
});

test("div errors: zero divisor and overflow", () => {
  assert.equal(Decimal.ONE.checkedDiv(Decimal.ZERO), null);
  assert.throws(
    () => Decimal.ONE.div(d("0.00")),
    (error: Error) =>
      error instanceof DecimalError &&
      error.kind === "division_by_zero" &&
      error.message === "division by zero"
  );
  assert.equal(Decimal.MAX.checkedDiv(d("0.1")), null);
  assert.throws(
    () => Decimal.MAX.div(d("0.1")),
    (error: Error) => error instanceof DecimalError && error.kind === "overflow"
  );
});

test("rem keeps the dividend sign and the larger scale", () => {
  const cases: ReadonlyArray<readonly [string, string, string]> = [
    ["2", "3", "2"],
    ["-2", "3", "-2"],
    ["2", "-3", "2"],
    ["-2", "-3", "-2"],
    ["6", "3", "0"],
    ["42.2", "11.9", "6.5"],
    ["2.1", "3", "2.1"],
    ["2", "3.1", "2"],
    ["2.0", "3.1", "2.0"],
    ["4", "3.1", "0.9"],
    ["2", "2", "0"],
    ["-2", "2", "0"],
    ["5", "2.5", "0.0"],
    ["-7.5", "2", "-1.5"],
  ];
  for (const [left, right, expected] of cases) {
    assert.equal(
      d(left).rem(d(right)).toString(),
      expected,
      `${left}%${right}`
    );
  }
  assert.equal(Decimal.ONE.checkedRem(Decimal.ZERO), null);
  assert.throws(() => Decimal.ONE.rem(Decimal.ZERO), DecimalError);
});

test("round is banker's rounding", () => {
  const cases: ReadonlyArray<readonly [string, number, string]> = [
    ["6.12345", 2, "6.12"],
    ["6.126", 2, "6.13"],
    ["-6.126", 2, "-6.13"],
    ["6.5", 0, "6"],
    ["7.5", 0, "8"],
    ["1.2250", 2, "1.22"],
    ["1.2252", 2, "1.23"],
    ["1.2249", 2, "1.22"],
    ["6.1", 2, "6.1"],
    ["0.0000", 2, "0.00"],
    ["0.6666666666666666666666666666", 2, "0.67"],
    ["1.40", 0, "1"],
    ["2.60", 0, "3"],
    ["2.1234567890123456789012345678", 27, "2.123456789012345678901234568"],
  ];
  for (const [input, dp, expected] of cases) {
    assert.equal(d(input).roundDp(dp).toString(), expected, `${input}@${dp}`);
  }
  assert.equal(d("2.5").round().toString(), "2");
  assert.equal(d("-2.5").round().toString(), "-2");
  assert.equal(d("3.5").round().toString(), "4");
});

test("round half away from zero and the other strategies", () => {
  const cases: ReadonlyArray<readonly [string, RoundingStrategy, string]> = [
    ["2.5", "midpoint_away_from_zero", "3"],
    ["-2.5", "midpoint_away_from_zero", "-3"],
    ["2.1", "midpoint_away_from_zero", "2"],
    ["2.5", "midpoint_toward_zero", "2"],
    ["2.8", "midpoint_toward_zero", "3"],
    ["-3.5", "midpoint_toward_zero", "-3"],
    ["2.8", "to_zero", "2"],
    ["-2.8", "to_zero", "-2"],
    ["2.1", "away_from_zero", "3"],
    ["-2.1", "away_from_zero", "-3"],
    ["2.8", "to_negative_infinity", "2"],
    ["-2.1", "to_negative_infinity", "-3"],
    ["2.1", "to_positive_infinity", "3"],
    ["-2.8", "to_positive_infinity", "-2"],
  ];
  for (const [input, strategy, expected] of cases) {
    assert.equal(
      d(input).roundDp(0, strategy).toString(),
      expected,
      `${input} ${strategy}`
    );
  }
  assert.equal(d("1.005").roundHalfAwayFromZero(2).toString(), "1.01");
  assert.equal(d("1.005").roundDp(2).toString(), "1.00");
  assert.equal(d("-0.125").roundHalfAwayFromZero(2).toString(), "-0.13");
});

test("floor, ceil, trunc, fract, normalize, abs, neg", () => {
  const floors: ReadonlyArray<readonly [string, string]> = [
    ["1", "1"],
    ["1.00", "1"],
    ["1.2345", "1"],
    ["-1", "-1"],
    ["-1.00", "-1"],
    ["-1.2345", "-2"],
    ["-0.5", "-1"],
  ];
  for (const [input, expected] of floors) {
    assert.equal(d(input).floor().toString(), expected, `floor ${input}`);
  }
  const ceils: ReadonlyArray<readonly [string, string]> = [
    ["1", "1"],
    ["1.00", "1"],
    ["1.2345", "2"],
    ["-1.00", "-1"],
    ["-1.2345", "-1"],
    ["0.5", "1"],
  ];
  for (const [input, expected] of ceils) {
    assert.equal(d(input).ceil().toString(), expected, `ceil ${input}`);
  }
  assert.equal(d("1.000000000000000000000001").trunc().toString(), "1");
  assert.equal(d("-1.9").trunc().toString(), "-1");
  assert.equal(d("-0.5").trunc().toString(), "0");
  assert.equal(
    d("1.000000000000000000000001").fract().toString(),
    "0.000000000000000000000001"
  );
  assert.equal(
    d("1.00000000000000000000").fract().toString(),
    "0.00000000000000000000"
  );
  assert.equal(d("-3.25").fract().toString(), "-0.25");
  assert.equal(d("0.00").fract().toString(), "0");
  assert.equal(d("1.10000000000000000000000").normalize().toString(), "1.1");
  assert.equal(d("-0.010").normalize().toString(), "-0.01");
  assert.equal(d("-0.0").normalize().toString(), "0");
  assert.equal(d("100").normalize().toString(), "100");
  assert.equal(d("-1.50").abs().toString(), "1.50");
  assert.equal(d("1.50").neg().toString(), "-1.50");
  assert.equal(d("0").neg().toString(), "0");
  assert.equal(d("2.00").isInteger(), true);
  assert.equal(d("2.01").isInteger(), false);
  assert.equal(d("-12.9").truncToBigInt(), BigInt(-12));
});

test("comparison is numeric and ignores the scale", () => {
  assert.equal(d("1.5").cmp(d("1.50")), 0);
  assert.equal(d("1.5").equals(d("1.50")), true);
  assert.equal(d("0.5").cmp(d("0.01")), 1);
  assert.equal(d("-0.5").cmp(d("-0.01")), -1);
  assert.equal(d("-0.0").cmp(Decimal.ZERO), 0);
  assert.equal(Decimal.MAX.cmp(Decimal.MIN), 1);
  // rust_decimal min/max return the first operand on a tie.
  assert.equal(Decimal.max(d("1.0"), d("1.00")).toString(), "1.0");
  assert.equal(Decimal.min(d("1.0"), d("1.00")).toString(), "1.0");
  assert.equal(Decimal.max(d("1"), d("2")).toString(), "2");
  assert.equal(d("5").clamp(d("1"), d("3")).toString(), "3");
  assert.equal(d("-5").clamp(d("1"), d("3")).toString(), "1");
  assert.equal(d("2.0").clamp(d("1"), d("3")).toString(), "2.0");
  assert.throws(() => d("2").clamp(d("3"), d("1")), RangeError);
});

test("fromNumber: exact integers, otherwise from_f64_retain", () => {
  assert.equal(text(Decimal.fromNumber(0.1)), "0.1000000000000000055511151231");
  assert.equal(text(Decimal.fromNumber(5.1)), "5.0999999999999996447286321175");
  assert.equal(text(Decimal.fromNumber(5)), "5");
  assert.equal(text(Decimal.fromNumber(-0)), "0");
  assert.equal(text(Decimal.fromNumber(1.5)), "1.5");
  assert.equal(text(Decimal.fromNumber(9007199254740991)), "9007199254740991");
  assert.equal(text(Decimal.fromNumber(1e20)), "100000000000000000000");
  assert.equal(text(Decimal.fromNumber(-2.75)), "-2.75");
  assert.equal(Decimal.fromNumber(1e30), null);
  assert.equal(Decimal.fromNumber(Number.NaN), null);
  assert.equal(Decimal.fromNumber(Infinity), null);
  assert.equal(text(Decimal.fromF64Retain(2)), "2");
  // Below 28 places the retained digits run out and the result is zero.
  assert.equal(text(Decimal.fromF64Retain(1e-30)), "0");
  assert.equal(text(Decimal.fromF64Retain(-1e-300)), "0");
});

test("toNumber follows rust_decimal 1.43 as_f64", () => {
  const cases: ReadonlyArray<readonly [string, number]> = [
    ["5", 5],
    ["-5", -5],
    ["0.1", 0.1],
    ["0.0", 0],
    ["-0.0", 0],
    ["0.0000000000025", 0.25e-11],
    ["1000000.0000000000025", 1e6],
    ["0.000000000000000000000000025", 0.25e-25],
    ["2.1234567890123456789012345678", 2.1234567890123456789012345678],
    ["21234567890123456789012345678", 21234567890123458000000000000],
    ["-21234567890123456789012345678", -21234567890123458000000000000],
    ["1.59283191", 1.59283191],
    ["2.2238", 2.2238],
    ["2.2238123", 2.2238123],
    ["1000000.000000000000000000", 1000000],
  ];
  for (const [input, expected] of cases) {
    assert.equal(d(input).toNumber(), expected, input);
  }
});

test("parse rounds digits beyond 28 places (rust_decimal vectors)", () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    ["11.111111111111111111111111111", "11.111111111111111111111111111"],
    ["11.11111111111111111111111111111", "11.111111111111111111111111111"],
    ["11.1111111111111111111111111115", "11.111111111111111111111111112"],
    ["115.111111111111111111111111111", "115.11111111111111111111111111"],
    ["1115.11111111111111111111111111", "1115.1111111111111111111111111"],
    ["11.1111111111111111111111111195", "11.111111111111111111111111120"],
    ["99.9999999999999999999999999995", "100.00000000000000000000000000"],
    ["-11.1111111111111111111111111195", "-11.111111111111111111111111120"],
    ["-99.9999999999999999999999999995", "-100.00000000000000000000000000"],
    ["3.1415926535897932384626433832", "3.1415926535897932384626433832"],
    [
      "8808257419827262908.5944405087133154018",
      "8808257419827262908.594440509",
    ],
    [
      "8097370036018690744.2590371159596744091",
      "8097370036018690744.259037116",
    ],
    ["1.234567890123456789012345678949999", "1.2345678901234567890123456789"],
    [".00000000000000000000000000001", "0.0000000000000000000000000000"],
    [".10000000000000000000000000000", "0.1000000000000000000000000000"],
    ["1_000", "1000"],
    ["1_____________0", "10"],
    ["0.1_23_456", "0.123456"],
    ["1_234.56", "1234.56"],
    [
      "8_097_370_036_018_690_744.259_037_115_959_674_409_1",
      "8097370036018690744.259037116",
    ],
    ["+7", "7"],
    ["-0", "0"],
    ["79228162514264337593543950335", "79228162514264337593543950335"],
  ];
  for (const [input, expected] of cases) {
    assert.equal(parsed(Decimal.parse(input)), expected, input);
  }
});

test("parseExact rejects digits that do not fit", () => {
  const underflow = "Number has a high precision that can not be represented.";
  assert.equal(
    parsed(Decimal.parseExact("11.111111111111111111111111111")),
    "11.111111111111111111111111111"
  );
  assert.equal(
    parsed(Decimal.parseExact("0.00000_00000_00000_00000_00000_001")),
    "0.0000000000000000000000000001"
  );
  for (const input of [
    "11.11111111111111111111111111111",
    "99.9999999999999999999999999995",
    "8097370036018690744.2590371109596744091",
    ".00000000000000000000000000001",
    ".10000000000000000000000000000",
    "0.00000_00000_00000_00000_00000_0001",
  ]) {
    assert.equal(parseError(Decimal.parseExact(input)), underflow, input);
  }
});

test("parse error messages", () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    ["", "Invalid decimal: empty"],
    ["-", "Invalid decimal: no digits found"],
    [".", "Invalid decimal: no digits found"],
    ["_1", "Invalid decimal: must start lead with a number"],
    ["1.0.0", "Invalid decimal: two decimal points"],
    ["10_00.0_00.0", "Invalid decimal: two decimal points"],
    ["1e5", "Invalid decimal: unknown character"],
    ["1\u00e9", "Invalid decimal: unknown character"],
    ["--1", "Invalid decimal: unknown character"],
    [" 1", "Invalid decimal: unknown character"],
    [
      "79228162514264337593543950336",
      "Invalid decimal: overflow from too many digits",
    ],
    [
      "79228162514264337593543950340",
      "Invalid decimal: overflow from too many digits",
    ],
  ];
  for (const [input, expected] of cases) {
    assert.equal(
      parseError(Decimal.parse(input)),
      expected,
      JSON.stringify(input)
    );
  }
});

test("parseScientific (rust_decimal from_scientific vectors)", () => {
  const values: ReadonlyArray<readonly [string, string]> = [
    ["9.7e-7", "0.00000097"],
    ["9e-7", "0.0000009"],
    ["1.2e10", "12000000000"],
    ["1.2e+10", "12000000000"],
    ["12e10", "120000000000"],
    ["9.7E-7", "0.00000097"],
    ["1.2345E-24", "0.0000000000000000000000012345"],
    ["12345E-28", "0.0000000000000000000000012345"],
    ["1.2345E0", "1.2345"],
    ["1.50e1", "15.0"],
    ["1E28", "10000000000000000000000000000"],
  ];
  for (const [input, expected] of values) {
    assert.equal(parsed(Decimal.parseScientific(input)), expected, input);
  }
  const errors: ReadonlyArray<readonly [string, string]> = [
    [
      "-20165.4676_e-+4294967292",
      "Scale exceeds the maximum precision allowed: 4294967292 > 28",
    ],
    ["1.2345E-28", "Scale exceeds the maximum precision allowed: 32 > 28"],
    ["12345E29", "Scale exceeds the maximum precision allowed: 29 > 28"],
    ["12345E28", "Number exceeds maximum value that can be represented."],
    ["123", "Failed to parse"],
    ["1e", "Failed to parse"],
    ["1e-x", "Failed to parse"],
    ["xe5", "Invalid decimal: unknown character"],
  ];
  for (const [input, expected] of errors) {
    assert.equal(parseError(Decimal.parseScientific(input)), expected, input);
  }
});

test("factories enforce the 96-bit mantissa and the 0..=28 scale", () => {
  const limit = BigInt("79228162514264337593543950336");
  assert.equal(Decimal.fromParts(limit, 0), null);
  assert.equal(
    text(Decimal.fromParts(limit - BigInt(1), 28)),
    "7.9228162514264337593543950335"
  );
  assert.equal(Decimal.fromParts(BigInt(1), 29), null);
  assert.equal(Decimal.fromParts(BigInt(1), -1), null);
  assert.equal(Decimal.fromBigInt(-limit), null);
  assert.equal(text(Decimal.fromBigInt(BigInt(-42))), "-42");
  assert.throws(() => new Decimal(limit, 0), RangeError);
  assert.throws(() => new Decimal(BigInt(1), 1.5), RangeError);
});
