import test from "node:test";
import assert from "node:assert/strict";

import { formatParseError, lineColumn } from "../syntax/errors";
import { parseEffectProgram } from "../syntax/programParser";
import { NO_LOCATIONS, locateProgram } from "./locate";
import type { Program, Statement } from "../syntax/ast";
import type { LocatedNode, ProgramLocations } from "./locate";

function parse(source: string): Program {
  const parsed = parseEffectProgram(source);
  if (!parsed.ok) {
    throw new Error(formatParseError(parsed.error));
  }
  return parsed.value;
}

function at(
  source: string,
  locations: ProgramLocations,
  node: LocatedNode | undefined
): string {
  assert.ok(node !== undefined);
  const offset = locations.offsetOf(node);
  assert.ok(offset !== null);
  const { line, column } = lineColumn(source, offset);
  return `${line}:${column}`;
}

function statementAt(
  statements: readonly Statement[],
  index: number
): Statement {
  const statement = statements[index];
  assert.ok(statement !== undefined);
  return statement;
}

const SOURCE = [
  "// @program(timeframe=60)",
  "",
  "# module state",
  'let label = "€"',
  "struct Leg:",
  '    @title("Price")',
  "    price: number",
  "    note: string?",
  'module.start("signals")',
  "",
  "fn main(signal):",
  "    // comment inside a body",
  "    if signal == null:",
  "        return None",
  "    else:",
  "        for leg in signal.legs:",
  "            alert.info(label)",
  "    total = 1",
  "",
  '@on_action("set_amount")',
  "@another(1)",
  "fn on_set(values):",
  "    return values",
  "",
].join("\r\n");

test("every statement, struct part and function header gets its line", () => {
  const program = parse(SOURCE);
  const locations = locateProgram(SOURCE, program);
  const [declaration, moduleStart] = program.statements;
  const [leg] = program.structs;
  const [main, onSet] = program.functions;
  assert.ok(leg !== undefined && main !== undefined && onSet !== undefined);

  assert.equal(at(SOURCE, locations, declaration), "4:1");
  assert.equal(at(SOURCE, locations, moduleStart), "9:1");
  assert.equal(at(SOURCE, locations, leg), "5:1");
  assert.equal(at(SOURCE, locations, leg.fields[0]?.annotations[0]), "6:5");
  assert.equal(at(SOURCE, locations, leg.fields[0]), "7:5");
  assert.equal(at(SOURCE, locations, leg.fields[1]), "8:5");

  assert.equal(at(SOURCE, locations, main), "11:1");
  const branch = statementAt(main.body, 0);
  assert.equal(at(SOURCE, locations, branch), "13:5");
  assert.ok(branch.kind === "if" && branch.elseBranch !== null);
  assert.equal(at(SOURCE, locations, branch.thenBranch[0]), "14:9");
  const loop = statementAt(branch.elseBranch, 0);
  assert.equal(at(SOURCE, locations, loop), "16:9");
  assert.ok(loop.kind === "for_each");
  assert.equal(at(SOURCE, locations, loop.body[0]), "17:13");
  assert.equal(at(SOURCE, locations, main.body[1]), "18:5");

  assert.equal(at(SOURCE, locations, onSet.annotations[0]), "20:1");
  assert.equal(at(SOURCE, locations, onSet.annotations[1]), "21:1");
  assert.equal(at(SOURCE, locations, onSet), "22:1");
  assert.equal(at(SOURCE, locations, onSet.body[0]), "23:5");
});

test("offsets are UTF-8 byte offsets", () => {
  const program = parse(SOURCE);
  const locations = locateProgram(SOURCE, program);
  const [, moduleStart] = program.statements;
  assert.ok(moduleStart !== undefined);
  const prefix = SOURCE.slice(0, SOURCE.indexOf("module.start"));
  assert.equal(
    locations.offsetOf(moduleStart),
    new TextEncoder().encode(prefix).length
  );
});

test("a tree that does not come from the source gets no offsets", () => {
  const program = parse("fn main():\n    return 1");
  const locations = locateProgram(
    "let a = 1\nfn main():\n    return 1",
    program
  );
  const [main] = program.functions;
  assert.ok(main !== undefined);
  assert.equal(locations.offsetOf(main), null);
  assert.equal(locations.offsetOf(statementAt(main.body, 0)), null);
  assert.equal(NO_LOCATIONS.offsetOf(main), null);
});
