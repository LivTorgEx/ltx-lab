import test from "node:test";
import assert from "node:assert/strict";

import { formatParseError } from "../syntax/errors";
import { parseEffectProgram, parseProgram } from "../syntax/programParser";
import { checkProgram } from "./program";
import type { Program } from "../syntax/ast";

function check(source: string): string {
  const parsed = parseEffectProgram(source);
  if (!parsed.ok) {
    throw new Error(formatParseError(parsed.error));
  }
  const result = checkProgram(parsed.value, source);
  return result.ok ? "ok" : result.error.message;
}

const STRUCTS = [
  "struct Leg:",
  "    price: number",
  "    note: string?",
  "struct Plan:",
  "    entry: Leg",
  "    exit: Leg?",
  "    legs: [Leg]",
  "    size: decimal",
  "",
].join("\n");

function withStructs(body: string): string {
  return `${STRUCTS}fn main() -> Plan:\n${body}`;
}

const LEG = 'Leg{price: 1, note: "a"}';

test("a literal of the return struct passes", () => {
  assert.equal(
    check(
      withStructs(
        `    return Plan{entry: ${LEG}, exit: null, legs: [${LEG}], size: decimal.from("1")}`
      )
    ),
    "ok"
  );
});

test("field values are checked against the field types", () => {
  const plan = (fields: string): string =>
    check(withStructs(`    let n = 1\n    return Plan{${fields}}`));
  const rest = `exit: null, legs: [], size: decimal.from("1")`;
  assert.equal(
    plan(`entry: null, ${rest}`),
    "null is not allowed by this schema"
  );
  assert.equal(
    plan(`entry: 1, ${rest}`),
    "literal type does not match its declared schema"
  );
  assert.equal(
    plan(`entry: n, ${rest}`),
    "expression type number does not match its declared schema"
  );
  assert.equal(
    plan(`entry: Plan{}, ${rest}`),
    "struct `Plan` does not match the declared output type"
  );
  assert.equal(
    plan(`entry: Leg{price: "x", note: null}, ${rest}`),
    "literal type does not match its declared schema"
  );
  assert.equal(
    plan(`entry: ${LEG}, exit: ${LEG}, legs: [1], size: n`),
    "expression type number does not match its declared schema"
  );
  assert.equal(
    plan(`entry: ${LEG}, exit: null, legs: [1], size: "1.5"`),
    "literal type does not match its declared schema"
  );
  assert.equal(
    plan(`entry: Leg{price: 1}, ${rest}`),
    "required field `note` is missing from `Leg`"
  );
  assert.equal(
    plan(`entry: ${LEG}, exit: null, legs: []`),
    "required field `size` is missing from `Plan`"
  );
  assert.equal(
    plan(`entry: ${LEG}, colour: 1, ${rest}`),
    "struct `Plan` has no field `colour`"
  );
});

test("required fields are reported in name order", () => {
  assert.equal(
    check(withStructs("    return Plan{}")),
    "required field `entry` is missing from `Plan`"
  );
  assert.equal(
    check(
      "struct S:\n    b: number\n    a: number\nfn main():\n    return S{}"
    ),
    "required field `a` is missing from `S`"
  );
});

test("the declared return type reaches both branches of a conditional", () => {
  assert.equal(
    check(
      withStructs(
        `    return Plan{entry: ${LEG}, exit: null, legs: [], size: decimal.from("1")} if $.ok else 1`
      )
    ),
    "literal type does not match its declared schema"
  );
  assert.equal(
    check(withStructs("    return $.plan if $.ok else null")),
    "null is not allowed by this schema"
  );
});

test("unknown struct names fail once any struct is declared", () => {
  assert.equal(
    check(`${STRUCTS}fn main():\n    return Point{x: 1}`),
    "unknown struct type `Point`; type names come from titled object schemas"
  );
  assert.equal(check("fn main():\n    return Point{x: 1}"), "ok");
  assert.equal(
    check('fn main():\n    return Point{x: 1 + "a"}'),
    "arithmetic requires numbers of one type, got string"
  );
});

test("struct literals of declared types may appear anywhere", () => {
  assert.equal(
    check(
      `${STRUCTS}fn main():\n    let leg = ${LEG}\n    return [leg, Leg{price: 2, note: null}]`
    ),
    "ok"
  );
  assert.equal(
    check(`${STRUCTS}fn main():\n    return Leg{price: 1}`),
    "required field `note` is missing from `Leg`"
  );
});

test("named arguments are not struct literals", () => {
  assert.equal(
    check(
      `${STRUCTS}let size = input.number("size", 1, title="Size", min=1)\nfn main():\n    return size`
    ),
    "ok"
  );
  assert.equal(
    check(
      `${STRUCTS}let size = input.number("size", 1, title=1 + "a")\nfn main():\n    return size`
    ),
    "arithmetic requires numbers of one type, got string"
  );
});

test("a bare return in a struct function returns null", () => {
  assert.equal(
    check(withStructs("    return")),
    "null is not allowed by this schema"
  );
});

test("the returning program form is checked the same way", () => {
  const source = 'struct A:\n    x: number\nfn main() -> A:\n    A{x: "one"}';
  const parsed = parseProgram(source);
  if (!parsed.ok) {
    throw new Error(formatParseError(parsed.error));
  }
  const program: Program = parsed.value;
  const result = checkProgram(program, source);
  assert.deepEqual(result, {
    ok: false,
    error: {
      message: "literal type does not match its declared schema",
      offset: 44,
    },
  });
});
