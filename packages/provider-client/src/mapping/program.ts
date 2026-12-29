/**
 * Multi-line catalog mapping programs: `const` declarations, `if` / `else` blocks and
 * `return`, with blocks marked by space indentation. Expressions stay as source text and
 * are evaluated by the mapper.
 */
export type ProgramStatement =
  | { kind: "const"; name: string; expression: string }
  | { kind: "return"; expression: string | null }
  | {
      kind: "if";
      condition: string;
      whenTrue: ProgramStatement[];
      whenFalse: ProgramStatement[];
    };

type ProgramLine = {
  indent: number;
  source: string;
};

type ParsedBlock = {
  statements: ProgramStatement[];
  next: number;
};

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function isProgram(expression: string): boolean {
  return expression.trim().includes("\n");
}

export function parseProgram(source: string): ProgramStatement[] {
  const lines = programLines(source);
  if (lines.length === 0)
    throw new Error("Catalog mapping program cannot be empty");
  const block = parseBlock(lines, 0, 0);
  if (block.next !== lines.length) {
    throw new Error("Catalog mapping program has unexpected indentation");
  }
  return block.statements;
}

function programLines(source: string): ProgramLine[] {
  const lines: ProgramLine[] = [];
  for (const rawLine of source.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    const indent = line.length - line.replace(/^ +/, "").length;
    if (line[indent] === "\t") {
      throw new Error(
        "Catalog mapping programs do not support tab indentation"
      );
    }
    const content = line.trim();
    if (content === "" || content.startsWith("#") || content.startsWith("//"))
      continue;
    lines.push({ indent, source: content });
  }
  return lines;
}

function parseBlock(
  lines: ProgramLine[],
  start: number,
  indent: number
): ParsedBlock {
  const statements: ProgramStatement[] = [];
  let index = start;
  while (index < lines.length) {
    const line = lines[index];
    if (line === undefined || line.indent < indent) break;
    if (line.indent > indent)
      throw new Error("Catalog mapping program has unexpected indentation");
    index += 1;

    if (!line.source.startsWith("if ")) {
      statements.push(parseSimpleStatement(line.source));
      continue;
    }
    if (!line.source.endsWith(":")) {
      throw new Error(
        "Catalog mapping program expects ':' after an if condition"
      );
    }
    const condition = line.source.slice(3, -1).trim();
    if (condition === "")
      throw new Error("Catalog mapping program if condition cannot be empty");
    const whenTrue = parseBlock(
      lines,
      index,
      childIndent(lines, index, indent)
    );
    index = whenTrue.next;

    let whenFalse: ProgramStatement[] = [];
    const elseLine = lines[index];
    if (
      elseLine !== undefined &&
      elseLine.indent === indent &&
      elseLine.source === "else:"
    ) {
      index += 1;
      const elseBlock = parseBlock(
        lines,
        index,
        childIndent(lines, index, indent)
      );
      whenFalse = elseBlock.statements;
      index = elseBlock.next;
    }
    statements.push({
      kind: "if",
      condition,
      whenTrue: whenTrue.statements,
      whenFalse,
    });
  }
  if (statements.length === 0)
    throw new Error("Catalog mapping program block cannot be empty");
  return { statements, next: index };
}

function childIndent(
  lines: ProgramLine[],
  index: number,
  parentIndent: number
): number {
  const next = lines[index];
  if (next === undefined || next.indent <= parentIndent) {
    throw new Error("Catalog mapping program expects an indented block");
  }
  return next.indent;
}

function parseSimpleStatement(source: string): ProgramStatement {
  if (source.startsWith("const ")) {
    const declaration = splitAssignment(source.slice(6));
    if (
      !declaration ||
      !IDENTIFIER.test(declaration.name) ||
      declaration.expression === ""
    ) {
      throw new Error(
        "Catalog mapping program declarations must use `const <name> = <expression>`"
      );
    }
    return {
      kind: "const",
      name: declaration.name,
      expression: declaration.expression,
    };
  }
  if (source === "return") return { kind: "return", expression: null };
  if (source.startsWith("return "))
    return { kind: "return", expression: source.slice(7).trim() };
  if (
    source.endsWith(":") ||
    source.startsWith("@") ||
    splitAssignment(source)
  ) {
    throw new Error(
      `Catalog mapping program statement is not supported by this client version: ${source}`
    );
  }
  // A bare expression line returns its value.
  return { kind: "return", expression: source };
}

function splitAssignment(
  source: string
): { name: string; expression: string } | null {
  let quote: string | null = null;
  let escaped = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quote !== null) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (
      char === "=" &&
      source[index - 1] !== "=" &&
      source[index + 1] !== "="
    ) {
      return {
        name: source.slice(0, index).trim(),
        expression: source.slice(index + 1).trim(),
      };
    }
  }
  return null;
}
