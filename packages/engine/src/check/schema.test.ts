import test from "node:test";
import assert from "node:assert/strict";

import { Decimal } from "../value/decimal";
import {
  NULL_VALUE,
  TRUE_VALUE,
  arrayValue,
  objectValue,
  stringValue,
} from "../value/value";
import {
  collectNamedTypes,
  schemaEquals,
  schemaMatches,
  typeMatchesSchema,
  validateLiteral,
  validateSchemaValue,
} from "./schema";
import type { Value } from "../value/value";
import type { FieldSchema, ObjectSchema, ScalarSchema } from "./schema";

function scalar(type: ScalarSchema["type"], nullable = false): ScalarSchema {
  return { type, nullable, title: null, description: null };
}

function object(
  title: string | null,
  properties: readonly (readonly [string, FieldSchema])[],
  nullable = false
): ObjectSchema {
  return {
    type: "object",
    nullable,
    title,
    description: null,
    properties: new Map(properties),
  };
}

function number(value: number): Value {
  return { type: "number", value };
}

function decimal(text: string): Value {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return { type: "decimal", value: parsed.value };
}

const SWING = object("Swing", [
  ["note", scalar("string", true)],
  ["price", scalar("number")],
]);

const WAVES = object("Waves", [
  ["last", { ...SWING, nullable: true }],
  [
    "swings",
    {
      type: "array",
      nullable: false,
      title: null,
      description: null,
      items: SWING,
    },
  ],
]);

test("values of the declared shape pass", () => {
  const swing = objectValue([
    ["price", number(1)],
    ["note", NULL_VALUE],
    ["extra", TRUE_VALUE],
  ]);
  assert.equal(
    validateSchemaValue(
      objectValue([
        ["swings", arrayValue([swing, swing])],
        ["last", NULL_VALUE],
      ]),
      WAVES
    ),
    null
  );
  assert.equal(
    validateSchemaValue(
      objectValue([
        ["price", { type: "bigint", value: BigInt(2) ** BigInt(60) }],
        ["note", stringValue("x")],
      ]),
      SWING
    ),
    null
  );
});

test("problems name the failing path", () => {
  assert.equal(validateSchemaValue(NULL_VALUE, SWING), "$ cannot be null");
  assert.equal(
    validateSchemaValue(number(1), SWING),
    "$ has the wrong type: expected object, got number"
  );
  assert.equal(
    validateSchemaValue(objectValue([]), SWING),
    "$.note is required"
  );
  assert.equal(
    validateSchemaValue(
      objectValue([
        ["price", decimal("1.5")],
        ["note", NULL_VALUE],
      ]),
      SWING
    ),
    "$.price has the wrong type: expected number, got Decimal"
  );
  assert.equal(
    validateSchemaValue(
      objectValue([
        [
          "swings",
          arrayValue([
            objectValue([
              ["price", number(1)],
              ["note", NULL_VALUE],
            ]),
            objectValue([
              ["price", stringValue("2")],
              ["note", NULL_VALUE],
            ]),
          ]),
        ],
        ["last", NULL_VALUE],
      ]),
      WAVES
    ),
    "$.swings[1].price has the wrong type: expected number, got string"
  );
});

test("a decimal field accepts decimals and decimal text", () => {
  const amount = object("Order", [["amount", scalar("decimal")]]);
  const check = (value: Value): string | null =>
    validateSchemaValue(objectValue([["amount", value]]), amount);
  assert.equal(check(decimal("1.25")), null);
  assert.equal(check(stringValue("1.25")), null);
  assert.equal(check(stringValue("1e-3")), null);
  assert.equal(
    check(stringValue("abc")),
    "$.amount has the wrong type: expected decimal, got string"
  );
  assert.equal(
    check(number(1)),
    "$.amount has the wrong type: expected decimal, got number"
  );
});

test("expression types and literals match schemas", () => {
  assert.ok(typeMatchesSchema("number", scalar("number")));
  assert.ok(!typeMatchesSchema("number", scalar("decimal")));
  assert.ok(typeMatchesSchema("null", scalar("string", true)));
  assert.ok(!typeMatchesSchema("null", scalar("string")));
  assert.ok(typeMatchesSchema("object", SWING));
  assert.equal(
    validateLiteral({ kind: "number", value: 1 }, scalar("number")),
    null
  );
  assert.equal(
    validateLiteral({ kind: "string", value: "1" }, scalar("decimal")),
    "literal type does not match its declared schema"
  );
  assert.equal(
    validateLiteral({ kind: "null" }, scalar("boolean")),
    "null is not allowed by this schema"
  );
  assert.equal(
    validateLiteral({ kind: "null" }, scalar("boolean", true)),
    null
  );
});

test("struct schemas match by title and properties", () => {
  assert.ok(schemaMatches(SWING, { ...SWING, nullable: true }));
  assert.ok(!schemaMatches(SWING, object("Other", [...SWING.properties])));
  assert.ok(
    !schemaMatches(SWING, object("Swing", [["price", scalar("number")]]))
  );
  assert.ok(!schemaMatches(SWING, scalar("number")));
  assert.ok(schemaEquals(WAVES, WAVES));
  assert.ok(!schemaEquals(SWING, { ...SWING, nullable: true }));
});

test("named types collect nested titles and reject ambiguous ones", () => {
  const types = new Map<string, ObjectSchema>();
  assert.equal(collectNamedTypes(WAVES, types), null);
  assert.deepEqual([...types.keys()].sort(), ["Swing", "Waves"]);
  assert.equal(
    collectNamedTypes(object("Swing", [["price", scalar("string")]]), types),
    "schema type name `Swing` is ambiguous"
  );
});
