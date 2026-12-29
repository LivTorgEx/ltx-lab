import test from "node:test";
import assert from "node:assert/strict";

import { formatParseError } from "../syntax/errors";
import { parseEffectProgram } from "../syntax/programParser";
import { declaredStructs, returnStruct, structSchema } from "./declarations";
import { locateProgram } from "./locate";
import type { Program } from "../syntax/ast";
import type { DeclaredStruct } from "./declarations";
import type { CheckError } from "./result";

function parse(source: string): Program {
  const parsed = parseEffectProgram(source);
  if (!parsed.ok) {
    throw new Error(formatParseError(parsed.error));
  }
  return parsed.value;
}

function declared(source: string): readonly DeclaredStruct[] {
  const program = parse(source);
  const result = declaredStructs(program, locateProgram(source, program));
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

function problem(source: string): CheckError {
  const program = parse(source);
  const result = declaredStructs(program, locateProgram(source, program));
  if (result.ok) {
    throw new Error("expected a declaration error");
  }
  return result.error;
}

const MAIN = "fn main():\n    return 1";

test("struct fields keep source order, types and annotations", () => {
  const [swing, waves] = declared(
    [
      "struct Swing:",
      '    @title("Price")',
      '    @description("Pivot price")',
      "    price: decimal",
      "    confirmed: boolean",
      "    label: string?",
      "struct Waves:",
      '    @description("Every swing")',
      "    swings: [Swing]?",
      "    counts: [[number]]",
      MAIN,
    ].join("\n")
  );
  assert.deepEqual(swing, {
    name: "Swing",
    fields: [
      {
        name: "price",
        schema: {
          type: "decimal",
          nullable: false,
          title: "Price",
          description: "Pivot price",
        },
      },
      {
        name: "confirmed",
        schema: {
          type: "boolean",
          nullable: false,
          title: null,
          description: null,
        },
      },
      {
        name: "label",
        schema: {
          type: "string",
          nullable: true,
          title: null,
          description: null,
        },
      },
    ],
  });
  assert.ok(swing !== undefined && waves !== undefined);
  assert.deepEqual(waves.fields[0]?.schema, {
    type: "array",
    nullable: true,
    title: null,
    description: "Every swing",
    items: structSchema(swing),
  });
  assert.deepEqual(waves.fields[1]?.schema, {
    type: "array",
    nullable: false,
    title: null,
    description: null,
    items: {
      type: "array",
      nullable: false,
      title: null,
      description: null,
      items: {
        type: "number",
        nullable: false,
        title: null,
        description: null,
      },
    },
  });
});

test("a struct schema is titled with its name and orders properties by name", () => {
  const [point] = declared(
    "struct Point:\n    y: number\n    x: number\n" + MAIN
  );
  assert.ok(point !== undefined);
  const schema = structSchema(point);
  assert.equal(schema.title, "Point");
  assert.equal(schema.nullable, false);
  assert.equal(schema.description, null);
  assert.deepEqual([...schema.properties.keys()], ["x", "y"]);
});

test("a struct-typed field takes the struct name and keeps its description", () => {
  const structs = declared(
    [
      "struct Outer:",
      '    @description("The inner part")',
      "    inner: Inner?",
      "struct Inner:",
      "    value: number",
      MAIN,
    ].join("\n")
  );
  const inner = structs[0]?.fields[0]?.schema;
  assert.ok(inner !== undefined && inner.type === "object");
  assert.equal(inner.title, "Inner");
  assert.equal(inner.description, "The inner part");
  assert.equal(inner.nullable, true);
  assert.deepEqual([...inner.properties.keys()], ["value"]);
});

test("field annotation errors point at the annotation line", () => {
  assert.deepEqual(
    problem('struct A:\n    @color("red")\n    x: number\n' + MAIN),
    {
      message:
        "struct `A` field `x` has unsupported annotation @color; use @title or @description",
      offset: 14,
    }
  );
  assert.deepEqual(
    problem(
      'struct A:\n    @title("a")\n    @title("b")\n    x: number\n' + MAIN
    ),
    { message: "struct `A` field `x` repeats @title", offset: 30 }
  );
  for (const annotation of [
    "@title()",
    '@title("a", "b")',
    "@title(1)",
    '@description(text="a")',
  ]) {
    const name = annotation.startsWith("@title") ? "title" : "description";
    assert.equal(
      problem(`struct A:\n    ${annotation}\n    x: number\n${MAIN}`).message,
      `@${name} on \`A.x\` expects one string`,
      annotation
    );
  }
});

test("struct-typed fields cannot be renamed, unknown or self-containing", () => {
  assert.deepEqual(
    problem(
      'struct A:\n    @title("B")\n    b: B\nstruct B:\n    x: number\n' + MAIN
    ),
    {
      message:
        "struct `A` field `b`: @title cannot rename a struct-typed field; the struct name is its type",
      offset: 30,
    }
  );
  assert.deepEqual(problem("struct A:\n    b: [Missing]\n" + MAIN), {
    message: "struct `A` field `b`: unknown struct type `Missing`",
    offset: 14,
  });
  assert.deepEqual(problem("struct A:\n    items: [A]\n" + MAIN), {
    message: "struct `A` field `items`: struct `A` cannot contain itself",
    offset: 14,
  });
});

test("difference: nested errors read as one chain without 'runtime error:'", () => {
  // Live: "struct `A` field `b`: runtime error: struct `B` field `a`: ..."
  assert.deepEqual(
    problem("struct A:\n    b: B\nstruct B:\n    a: A?\n" + MAIN),
    {
      message:
        "struct `A` field `b`: struct `B` field `a`: struct `A` cannot contain itself",
      offset: 33,
    }
  );
  assert.equal(
    problem("struct A:\n    b: B\nstruct B:\n    c: Missing\n" + MAIN).message,
    "struct `A` field `b`: struct `B` field `c`: unknown struct type `Missing`"
  );
});

test("struct declarations are resolved in source order", () => {
  // B is resolved first, so its own error wins over A's nested one.
  assert.equal(
    problem("struct B:\n    c: Missing\nstruct A:\n    b: B\n" + MAIN).message,
    "struct `B` field `c`: unknown struct type `Missing`"
  );
});

test("errors have no offset without locations", () => {
  const result = declaredStructs(parse("struct A:\n    b: Missing\n" + MAIN));
  assert.deepEqual(result, {
    ok: false,
    error: {
      message: "struct `A` field `b`: unknown struct type `Missing`",
      offset: null,
    },
  });
});

test("return struct is the declared struct named by the function", () => {
  const source =
    "struct A:\n    x: number\nfn main() -> A:\n    return A{x: 1}\nfn other():\n    return 1";
  const program = parse(source);
  const structs = declared(source);
  assert.equal(returnStruct(program, structs, "main")?.name, "A");
  assert.equal(returnStruct(program, structs, "other"), null);
  assert.equal(returnStruct(program, structs, "missing"), null);
  assert.equal(returnStruct(program, [], "main"), null);
});
