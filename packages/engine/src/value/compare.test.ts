import test from "node:test";
import assert from "node:assert/strict";

import {
  checkedEquals,
  compareCodePoints,
  orderValues,
  sameTypeError,
  valuesEqual,
} from "./compare";
import { Decimal } from "./decimal";
import {
  NULL_VALUE,
  arrayValue,
  booleanValue,
  decimalValue,
  objectValue,
  stringValue,
} from "./value";
import type { Value } from "./value";

function decimal(text: string): Value {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return decimalValue(parsed.value);
}

function number(value: number): Value {
  return { type: "number", value };
}

test("strings order by code point, not by UTF-16 unit", () => {
  // U+FFFF is below U+10000, but its UTF-16 unit is above the surrogate pair.
  assert.equal(compareCodePoints("\uffff", "\u{10000}"), -1);
  assert.equal(compareCodePoints("\u{10000}", "\uffff"), 1);
  assert.equal("\u{10000}" < "\uffff", true);
  assert.equal(compareCodePoints("\ue000", "\u{1f600}"), -1);
  assert.equal(compareCodePoints("\u{1f600}", "\u{1f601}"), -1);
  assert.equal(compareCodePoints("a", "b"), -1);
  assert.equal(compareCodePoints("B", "a"), -1);
  assert.equal(compareCodePoints("ab", "a"), 1);
  assert.equal(compareCodePoints("", ""), 0);
  assert.equal(compareCodePoints("\u{1f600}x", "\u{1f600}x"), 0);
});

test("deep equality", () => {
  assert.equal(valuesEqual(decimal("1.5"), decimal("1.50")), true);
  assert.equal(
    valuesEqual(number(5), { type: "bigint", value: BigInt(5) }),
    false
  );
  assert.equal(valuesEqual(number(0), number(-0)), true);
  assert.equal(valuesEqual(NULL_VALUE, NULL_VALUE), true);
  assert.equal(valuesEqual(NULL_VALUE, booleanValue(false)), false);
  assert.equal(
    valuesEqual(
      objectValue([
        ["a", number(1)],
        ["b", arrayValue([decimal("2.0"), stringValue("x")])],
      ]),
      objectValue([
        ["b", arrayValue([decimal("2"), stringValue("x")])],
        ["a", number(1)],
      ])
    ),
    true
  );
  assert.equal(
    valuesEqual(
      objectValue([["a", number(1)]]),
      objectValue([
        ["a", number(1)],
        ["b", number(2)],
      ])
    ),
    false
  );
  assert.equal(
    valuesEqual(arrayValue([number(1)]), arrayValue([number(1), number(1)])),
    false
  );
  assert.equal(
    valuesEqual(arrayValue([number(1)]), arrayValue([number(2)])),
    false
  );
});

test("== compares null with anything and requires the same type otherwise", () => {
  assert.deepEqual(checkedEquals(NULL_VALUE, number(1)), {
    ok: true,
    value: false,
  });
  assert.deepEqual(checkedEquals(stringValue("a"), NULL_VALUE), {
    ok: true,
    value: false,
  });
  assert.deepEqual(checkedEquals(decimal("1"), decimal("1.0")), {
    ok: true,
    value: true,
  });
  assert.deepEqual(checkedEquals(number(1), stringValue("1")), {
    ok: false,
    message: "cannot use number and string together; cast explicitly",
  });
  assert.deepEqual(checkedEquals(decimal("1"), number(1)), {
    ok: false,
    message: "cannot use Decimal and number together; cast explicitly",
  });
  assert.equal(sameTypeError(number(1), number(2)), null);
});

test("ordering operators", () => {
  assert.deepEqual(orderValues(number(1), number(2)), { ok: true, value: -1 });
  assert.deepEqual(orderValues(decimal("2.50"), decimal("2.5")), {
    ok: true,
    value: 0,
  });
  assert.deepEqual(orderValues(decimal("-1"), decimal("0.5")), {
    ok: true,
    value: -1,
  });
  assert.deepEqual(
    orderValues(stringValue("\uffff"), stringValue("\u{10000}")),
    {
      ok: true,
      value: -1,
    }
  );
  assert.deepEqual(orderValues(number(1), decimal("1")), {
    ok: false,
    message: "cannot use number and Decimal together; cast explicitly",
  });
  assert.deepEqual(orderValues(booleanValue(true), booleanValue(false)), {
    ok: false,
    message: "arithmetic and ordering require numbers",
  });
  assert.deepEqual(orderValues(NULL_VALUE, NULL_VALUE), {
    ok: false,
    message: "arithmetic and ordering require numbers",
  });
  assert.deepEqual(
    orderValues(
      { type: "bigint", value: BigInt(1) },
      { type: "bigint", value: BigInt(2) }
    ),
    { ok: false, message: "arithmetic and ordering require numbers" }
  );
});
