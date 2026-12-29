/**
 * Source offsets for syntax-tree nodes.
 *
 * Syntax-tree nodes carry no offsets (as in Rust). The program grammar is
 * line based, so every statement, struct header, struct field, annotation and
 * function header starts on its own code line. `locateProgram` lists the code
 * lines with the same rules as the program parser (blank lines, `#` lines and
 * `//` lines are skipped) and walks the tree in source order to give each node
 * the byte offset of its line (after the indentation).
 *
 * The program must be the parse result of `source`. When the lines and the
 * tree do not line up, no node gets an offset.
 */
import { assertNever } from "../assertNever";
import { isIdentifier, trimRust, utf8Length } from "../syntax/text";
import type {
  Annotation,
  FunctionDefinition,
  Program,
  Statement,
  StructDefinition,
  StructField,
} from "../syntax/ast";

export type LocatedNode =
  | Statement
  | FunctionDefinition
  | StructDefinition
  | StructField
  | Annotation;

/** Byte offsets of syntax-tree nodes in their source. */
export class ProgramLocations {
  private readonly offsets: ReadonlyMap<LocatedNode, number>;

  constructor(offsets: ReadonlyMap<LocatedNode, number>) {
    this.offsets = offsets;
  }

  /** The byte offset of the node's line, or null when it is unknown. */
  offsetOf(node: LocatedNode): number | null {
    return this.offsets.get(node) ?? null;
  }
}

/** Locations for a program without source: every offset is unknown. */
export const NO_LOCATIONS = new ProgramLocations(new Map());

type CodeLine = {
  readonly indent: number;
  /** The line content, trimmed. */
  readonly text: string;
  /** Byte offset of the content (after the indentation). */
  readonly offset: number;
};

const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const SPACE = 0x20;

export function locateProgram(
  source: string,
  program: Program
): ProgramLocations {
  const offsets = new Map<LocatedNode, number>();
  const walker = new LineWalker(codeLines(source), offsets);
  return walker.program(program) ? new ProgramLocations(offsets) : NO_LOCATIONS;
}

/** The code lines, filtered exactly as the program parser filters them. */
function codeLines(source: string): readonly CodeLine[] {
  const lines: CodeLine[] = [];
  let offset = 0;
  let start = 0;
  while (start < source.length) {
    const feed = source.indexOf("\n", start);
    const end = feed < 0 ? source.length : feed + 1;
    const rawLine = source.slice(start, end);
    const line = trimLineEnding(rawLine);
    let indent = 0;
    while (indent < line.length && line.charCodeAt(indent) === SPACE) {
      indent += 1;
    }
    const text = trimRust(line.slice(indent));
    if (text !== "" && !text.startsWith("#") && !text.startsWith("//")) {
      lines.push({ indent, text, offset: offset + indent });
    }
    offset += utf8Length(rawLine);
    start = end;
  }
  return lines;
}

function trimLineEnding(line: string): string {
  let end = line.length;
  while (end > 0) {
    const unit = line.charCodeAt(end - 1);
    if (unit !== LINE_FEED && unit !== CARRIAGE_RETURN) {
      break;
    }
    end -= 1;
  }
  return line.slice(0, end);
}

/** The parser's `struct Name:` rule; returns the struct name or null. */
function structHeaderName(text: string): string | null {
  if (!text.startsWith("struct ") || !text.endsWith(":")) {
    return null;
  }
  const name = trimRust(text.slice("struct ".length, -1));
  return isIdentifier(name) ? name : null;
}

class LineWalker {
  private readonly lines: readonly CodeLine[];
  private readonly offsets: Map<LocatedNode, number>;
  private index = 0;

  constructor(lines: readonly CodeLine[], offsets: Map<LocatedNode, number>) {
    this.lines = lines;
    this.offsets = offsets;
  }

  program(program: Program): boolean {
    let structIndex = 0;
    let functionIndex = 0;
    let statementIndex = 0;
    for (;;) {
      const line = this.lines[this.index];
      if (line === undefined) {
        break;
      }
      if (line.indent !== 0) {
        return false;
      }
      const structName = structHeaderName(line.text);
      if (structName !== null) {
        const definition = program.structs[structIndex];
        structIndex += 1;
        if (definition === undefined || definition.name !== structName) {
          return false;
        }
        if (!this.structDefinition(definition)) {
          return false;
        }
        continue;
      }
      if (line.text.startsWith("@") || line.text.startsWith("fn ")) {
        const definition = program.functions[functionIndex];
        functionIndex += 1;
        if (definition === undefined || !this.functionDefinition(definition)) {
          return false;
        }
        continue;
      }
      const statement = program.statements[statementIndex];
      statementIndex += 1;
      if (statement === undefined || !this.statement(statement)) {
        return false;
      }
    }
    return (
      structIndex === program.structs.length &&
      functionIndex === program.functions.length &&
      statementIndex === program.statements.length
    );
  }

  private take(node: LocatedNode, expectedPrefix: string): boolean {
    const line = this.lines[this.index];
    if (line === undefined || !line.text.startsWith(expectedPrefix)) {
      return false;
    }
    this.index += 1;
    this.offsets.set(node, line.offset);
    return true;
  }

  private structDefinition(definition: StructDefinition): boolean {
    if (!this.take(definition, "struct ")) {
      return false;
    }
    for (const field of definition.fields) {
      for (const annotation of field.annotations) {
        if (!this.take(annotation, "@")) {
          return false;
        }
      }
      if (!this.take(field, field.name)) {
        return false;
      }
    }
    return true;
  }

  private functionDefinition(definition: FunctionDefinition): boolean {
    for (const annotation of definition.annotations) {
      if (!this.take(annotation, "@")) {
        return false;
      }
    }
    return this.take(definition, "fn ") && this.statements(definition.body);
  }

  private statements(statements: readonly Statement[]): boolean {
    return statements.every((statement) => this.statement(statement));
  }

  private statement(statement: Statement): boolean {
    switch (statement.kind) {
      case "declare":
        return this.take(statement, `${statement.declaration} `);
      // The returning program form turns expression lines into returns, so a
      // return line need not start with `return`.
      case "return":
      case "expression":
      case "assign":
        return this.take(statement, "");
      case "if": {
        if (
          !this.take(statement, "if ") ||
          !this.statements(statement.thenBranch)
        ) {
          return false;
        }
        if (statement.elseBranch === null) {
          return true;
        }
        const elseLine = this.lines[this.index];
        if (elseLine === undefined || elseLine.text !== "else:") {
          return false;
        }
        this.index += 1;
        return this.statements(statement.elseBranch);
      }
      case "for_each":
        return this.take(statement, "for ") && this.statements(statement.body);
      default:
        return assertNever(statement);
    }
  }
}
