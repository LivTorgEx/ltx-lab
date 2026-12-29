import test from "node:test";
import assert from "node:assert/strict";

import { Decimal } from "./decimal";
import {
  NULL_VALUE,
  arrayValue,
  booleanValue,
  decimalValue,
  emptyObject,
  finiteNumber,
  integerValue,
  numberFromDecimal,
  objectValue,
  stringValue,
  typeName,
  valueAsDecimal,
  valueAsInteger,
} from "./value";
import type { Value } from "./value";

function decimal(text: string): Decimal {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return parsed.value;
}

test("type names match the live error texts", () => {
  const cases: ReadonlyArray<readonly [Value, string]> = [
    [NULL_VALUE, "null"],
    [booleanValue(true), "boolean"],
    [{ type: "number", value: 1 }, "number"],
    [{ type: "bigint", value: BigInt(1) }, "bigint"],
    [decimalValue(Decimal.ONE), "Decimal"],
    [stringValue("x"), "string"],
    [arrayValue([]), "array"],
    [emptyObject(), "object"],
  ];
  for (const [value, expected] of cases) {
    assert.equal(typeName(value), expected);
  }
});

test("finiteNumber rejects NaN and infinities", () => {
  assert.deepEqual(finiteNumber(1.5), { type: "number", value: 1.5 });
  assert.equal(finiteNumber(Number.NaN), null);
  assert.equal(finiteNumber(Infinity), null);
  assert.equal(finiteNumber(-Infinity), null);
});

test("integerValue keeps exact integers as numbers, larger ones as bigint", () => {
  assert.deepEqual(integerValue(BigInt("9007199254740991")), {
    type: "number",
    value: 9007199254740991,
  });
  assert.deepEqual(integerValue(BigInt("-9007199254740991")), {
    type: "number",
    value: -9007199254740991,
  });
  assert.deepEqual(integerValue(BigInt("9007199254740992")), {
    type: "bigint",
    value: BigInt("9007199254740992"),
  });
  const i128Max = BigInt("170141183460469231730687303715884105727");
  assert.deepEqual(integerValue(i128Max), { type: "bigint", value: i128Max });
  assert.equal(integerValue(i128Max + BigInt(1)), null);
  assert.equal(integerValue(-i128Max - BigInt(2)), null);
});

test("valueAsInteger reads whole numbers and bigints", () => {
  assert.equal(valueAsInteger({ type: "number", value: 3 }), BigInt(3));
  assert.equal(valueAsInteger({ type: "number", value: -0 }), BigInt(0));
  assert.equal(valueAsInteger({ type: "number", value: 1.5 }), null);
  assert.equal(valueAsInteger({ type: "number", value: 2 ** 127 }), null);
  assert.equal(
    valueAsInteger({ type: "bigint", value: BigInt("12345678901234567890") }),
    BigInt("12345678901234567890")
  );
  assert.equal(valueAsInteger(stringValue("3")), null);
  assert.equal(valueAsInteger(decimalValue(Decimal.ONE)), null);
});

test("valueAsDecimal converts numbers with from_f64_retain", () => {
  assert.equal(
    valueAsDecimal({ type: "number", value: 0.1 })?.toString(),
    "0.1000000000000000055511151231"
  );
  assert.equal(valueAsDecimal({ type: "number", value: 42 })?.toString(), "42");
  assert.equal(
    valueAsDecimal(decimalValue(decimal("1.50")))?.toString(),
    "1.50"
  );
  assert.equal(
    valueAsDecimal({
      type: "bigint",
      value: BigInt("12345678901234567890"),
    })?.toString(),
    "12345678901234567890"
  );
  assert.equal(
    valueAsDecimal({ type: "bigint", value: BigInt(2) ** BigInt(100) }),
    null
  );
  assert.equal(valueAsDecimal(stringValue("1.5")), null);
  assert.equal(valueAsDecimal(NULL_VALUE), null);
});

test("numberFromDecimal uses the rust_decimal f64 conversion", () => {
  assert.deepEqual(numberFromDecimal(decimal("2.2238")), {
    type: "number",
    value: 2.2238,
  });
  assert.deepEqual(numberFromDecimal(decimal("-0.0000000000025")), {
    type: "number",
    value: -0.25e-11,
  });
});

test("objects keep insertion order and arrays are shared read-only", () => {
  const object = objectValue([
    ["b", stringValue("2")],
    ["a", stringValue("1")],
  ]);
  assert.deepEqual(Array.from(object.entries.keys()), ["b", "a"]);
  const items: Value[] = [booleanValue(false)];
  assert.equal(arrayValue(items).items.length, 1);
});
