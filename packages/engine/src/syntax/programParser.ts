/**
 * Indentation-based program parser (Rust `ast::parser::program`).
 *
 * - Lines are indented with spaces; a tab at the end of the indentation is an
 *   error. Blank lines and `#` lines are skipped; `//` lines are comments.
 * - `// @name(...)` lines before the first line of code are program metadata.
 * - Top level: `struct Name:` declarations, `@annotation(...)` lines followed
 *   by `fn name(params) [-> Type]:`, and statements.
 * - Statements: `let`/`const` declarations, `return [expr]`,
 *   `for name in expr:`, `if expr:` with an optional `else:`, dotted
 *   assignments and expression statements.
 * - Assignment detection: the first `=` outside a string that is not part of
 *   `==` makes the line an assignment. A bare expression statement with `!=`,
 *   `<=`, `>=` or a named argument therefore fails as an assignment, exactly
 *   as in the live parser. `let`/`const`/`return`/`for`/`if` lines are
 *   matched by keyword first and are not affected.
 *
 * Every offset is a UTF-8 byte offset into the program source, computed with
 * the same arithmetic as the live parser (including its approximations, such
 * as `let` value offsets that assume single spaces around `=`).
 */
import { parseExpression } from "./expressionParser";
import { parseFailure, parsed } from "./errors";
import {
  isIdentifier,
  trimEndRust,
  trimRust,
  trimStartRust,
  utf8Length,
} from "./text";
import type {
  Annotation,
  AnnotationArgument,
  DeclarationKind,
  Expression,
  FieldType,
  FunctionDefinition,
  Program,
  Statement,
  StructDefinition,
  StructField,
} from "./ast";
import type { ParseFailure, ParseResult } from "./errors";

type Line = {
  /** Leading spaces (bytes = characters). */
  readonly indent: number;
  /** The line without indentation and trailing whitespace. */
  readonly source: string;
  /** Byte offset of `source` in the program. */
  readonly offset: number;
};

type FunctionHeader = {
  readonly name: string;
  readonly parameters: readonly string[];
  readonly returnType: string | null;
};

/**
 * Rust `parse_program`: a trailing expression statement becomes a `return`
 * (except `runtime.set(...)` and `cursor.set(...)` calls).
 */
export function parseProgram(source: string): ParseResult<Program> {
  return parseLines(source, true);
}

/**
 * Rust `parse_effect_program`, used for bot programs: expression statements
 * stay statements.
 */
export function parseEffectProgram(source: string): ParseResult<Program> {
  return parseLines(source, false);
}

const TAB = 0x09;
const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const SPACE = 0x20;

/** Checked in this order, as in the live parser. */
const DECLARATION_KEYWORDS: readonly DeclarationKind[] = ["let", "const"];

function parseLines(
  source: string,
  returningExpressions: boolean
): ParseResult<Program> {
  if (trimRust(source) === "") {
    return parseFailure("program cannot be empty", 0);
  }

  const metadata: Annotation[] = [];
  const lines: Line[] = [];
  let codeStarted = false;
  let offset = 0;
  for (const rawLine of splitInclusiveLines(source)) {
    const line = trimLineEnding(rawLine);
    let indent = 0;
    while (indent < line.length && line.charCodeAt(indent) === SPACE) {
      indent += 1;
    }
    if (indent < line.length && line.charCodeAt(indent) === TAB) {
      return parseFailure(
        "tabs are not supported for indentation",
        offset + indent
      );
    }
    const content = line.slice(indent);
    const trimmed = trimRust(content);
    if (trimmed === "" || trimmed.startsWith("#")) {
      offset += utf8Length(rawLine);
      continue;
    }
    if (trimmed.startsWith("//")) {
      const directive = trimStartRust(trimmed.slice(2));
      if (directive.startsWith("@")) {
        const at = line.indexOf("@");
        const directiveOffset =
          offset + (at >= 0 ? utf8Length(line.slice(0, at)) : indent);
        if (codeStarted) {
          return parseFailure(
            "program metadata must appear before program code",
            directiveOffset
          );
        }
        if (indent !== 0) {
          return parseFailure(
            "program metadata must be unindented",
            offset + indent
          );
        }
        const annotation = parseAnnotation({
          indent: 0,
          source: directive,
          offset: directiveOffset,
        });
        if (!annotation.ok) {
          return annotation;
        }
        metadata.push(annotation.value);
      }
      offset += utf8Length(rawLine);
      continue;
    }
    codeStarted = true;
    lines.push({
      indent,
      source: trimEndRust(content),
      offset: offset + indent,
    });
    offset += utf8Length(rawLine);
  }

  const first = lines[0];
  if (first === undefined) {
    return parseFailure("program cannot be empty", 0);
  }
  if (first.indent !== 0) {
    return parseFailure("unexpected indentation", first.offset);
  }

  const parser = new ProgramParser(lines, returningExpressions);
  const structs: StructDefinition[] = [];
  const statements: Statement[] = [];
  const functions: FunctionDefinition[] = [];
  for (;;) {
    const line = parser.line();
    if (line === undefined) {
      break;
    }
    if (line.indent !== 0) {
      return parseFailure("unexpected indentation", line.offset);
    }

    const structName = structHeader(line.source);
    if (structName !== null) {
      parser.skip();
      const definition = parser.parseStruct(structName, line);
      if (!definition.ok) {
        return definition;
      }
      if (structs.some((existing) => existing.name === definition.value.name)) {
        return parseFailure(
          `struct \`${definition.value.name}\` is declared more than once`,
          line.offset
        );
      }
      structs.push(definition.value);
      continue;
    }

    const annotations: Annotation[] = [];
    for (;;) {
      const annotationLine = parser.line();
      if (
        annotationLine === undefined ||
        annotationLine.indent !== 0 ||
        !trimRust(annotationLine.source).startsWith("@")
      ) {
        break;
      }
      parser.skip();
      const annotation = parseAnnotation(annotationLine);
      if (!annotation.ok) {
        return annotation;
      }
      annotations.push(annotation.value);
    }

    const functionLine = parser.line();
    const nextIsFunction =
      functionLine !== undefined &&
      trimRust(functionLine.source).startsWith("fn ");
    if (annotations.length > 0 || nextIsFunction) {
      if (functionLine === undefined) {
        return parseFailure(
          "annotation must be followed by a top-level function declaration",
          line.offset
        );
      }
      if (functionLine.indent !== 0) {
        return parseFailure(
          "function declarations must be top-level",
          functionLine.offset
        );
      }
      const header = parseFunctionHeader(functionLine);
      if (!header.ok) {
        return header;
      }
      parser.skip();
      const bodyIndent = parser.nextChildIndent(0, functionLine.offset);
      if (!bodyIndent.ok) {
        return bodyIndent;
      }
      const body = parser.parseBlock(bodyIndent.value);
      if (!body.ok) {
        return body;
      }
      functions.push({
        name: header.value.name,
        parameters: header.value.parameters,
        returnType: header.value.returnType,
        annotations,
        body: body.value,
      });
      continue;
    }

    parser.skip();
    const statement = parser.parseStatement(line, 0);
    if (!statement.ok) {
      return statement;
    }
    statements.push(statement.value);
  }

  if (statements.length === 0 && functions.length === 0) {
    return parseFailure("program cannot be empty", 0);
  }
  return parsed({ metadata, structs, statements, functions });
}

class ProgramParser {
  private readonly lines: readonly Line[];
  private index = 0;
  private readonly returningExpressions: boolean;

  constructor(lines: readonly Line[], returningExpressions: boolean) {
    this.lines = lines;
    this.returningExpressions = returningExpressions;
  }

  /** The current line, or undefined after the last one. */
  line(): Line | undefined {
    return this.lines[this.index];
  }

  skip(): void {
    this.index += 1;
  }

  parseBlock(indent: number): ParseResult<readonly Statement[]> {
    const statements: Statement[] = [];
    for (;;) {
      const line = this.line();
      if (line === undefined || line.indent < indent) {
        break;
      }
      if (line.indent > indent) {
        return parseFailure("unexpected indentation", line.offset);
      }
      this.skip();
      const statement = this.parseStatement(line, indent);
      if (!statement.ok) {
        return statement;
      }
      statements.push(statement.value);
    }
    if (statements.length === 0) {
      return parseFailure("program block cannot be empty", 0);
    }
    return parsed(statements);
  }

  parseStruct(name: string, header: Line): ParseResult<StructDefinition> {
    const indent = this.nextChildIndent(0, header.offset);
    if (!indent.ok) {
      return indent;
    }
    const fields: StructField[] = [];
    let annotations: Annotation[] = [];
    for (;;) {
      const line = this.line();
      if (line === undefined || line.indent < indent.value) {
        break;
      }
      if (line.indent > indent.value) {
        return parseFailure("unexpected indentation", line.offset);
      }
      this.skip();
      const source = trimRust(line.source);
      if (source.startsWith("@")) {
        const annotation = parseAnnotation(line);
        if (!annotation.ok) {
          return annotation;
        }
        annotations.push(annotation.value);
        continue;
      }
      const colon = source.indexOf(":");
      if (colon < 0) {
        return parseFailure(
          "struct fields must use `<name>: <type>`",
          line.offset
        );
      }
      const field = trimRust(source.slice(0, colon));
      if (!isIdentifier(field)) {
        return parseFailure(
          "struct field name must be an identifier",
          line.offset
        );
      }
      if (fields.some((existing) => existing.name === field)) {
        return parseFailure(
          `struct \`${name}\` declares field \`${field}\` more than once`,
          line.offset
        );
      }
      const fieldType = parseFieldType(source.slice(colon + 1), line.offset);
      if (!fieldType.ok) {
        return fieldType;
      }
      fields.push({ name: field, fieldType: fieldType.value, annotations });
      annotations = [];
    }
    if (annotations.length > 0) {
      return parseFailure(
        "struct field annotations must be followed by a field",
        header.offset
      );
    }
    return parsed({ name, fields });
  }

  parseStatement(line: Line, indent: number): ParseResult<Statement> {
    const source = trimRust(line.source);
    const declaration = this.parseDeclaration(source, line);
    if (declaration !== null) {
      return declaration;
    }
    if (source.startsWith("var ")) {
      return parseFailure(
        "`var` is not a declaration; use `let` or `const`",
        line.offset
      );
    }
    if (source.startsWith("return ")) {
      const value = parseExpressionAt(source.slice(7), line.offset + 7);
      if (!value.ok) {
        return value;
      }
      return parsed({ kind: "return", value: value.value });
    }
    if (source === "return") {
      const value = parseExpressionAt("None", line.offset + 6);
      if (!value.ok) {
        return value;
      }
      return parsed({ kind: "return", value: value.value });
    }
    if (source.startsWith("for ")) {
      return this.parseForEach(source, line, indent);
    }
    if (source.startsWith("if ")) {
      return this.parseIf(source, line, indent);
    }

    const target = assignment(source);
    if (target !== null) {
      if (!isAssignmentTarget(target.left)) {
        return parseFailure(
          "assignment target must be a dotted identifier path",
          line.offset
        );
      }
      const value = parseExpressionAt(
        target.right,
        line.offset + utf8Length(target.left) + 1
      );
      if (!value.ok) {
        return value;
      }
      return parsed({ kind: "assign", path: target.left, value: value.value });
    }

    if (source.endsWith(":") || source.startsWith("else")) {
      return parseFailure("unsupported Python statement", line.offset);
    }
    const expression = parseExpressionAt(source, line.offset);
    if (!expression.ok) {
      return expression;
    }
    if (!this.returningExpressions || isContextMutation(expression.value)) {
      return parsed({ kind: "expression", expression: expression.value });
    }
    return parsed({ kind: "return", value: expression.value });
  }

  nextChildIndent(parent: number, offset: number): ParseResult<number> {
    const next = this.line();
    if (next === undefined) {
      return parseFailure("expected an indented block", offset);
    }
    if (next.indent <= parent) {
      return parseFailure("expected an indented block", next.offset);
    }
    return parsed(next.indent);
  }

  /** `let name = value` / `const name = value`; null for other lines. */
  private parseDeclaration(
    source: string,
    line: Line
  ): ParseResult<Statement> | null {
    for (const declaration of DECLARATION_KEYWORDS) {
      const keyword = `${declaration} `;
      if (!source.startsWith(keyword)) {
        continue;
      }
      const parts = assignment(source.slice(keyword.length));
      if (parts === null) {
        return parseFailure(
          "declaration must use `<name> = <expression>`",
          line.offset
        );
      }
      const name = trimRust(parts.left);
      if (!isIdentifier(name)) {
        return parseFailure(
          "declaration name must be an identifier",
          line.offset
        );
      }
      const value = parseExpressionAt(
        parts.right,
        line.offset + utf8Length(keyword) + utf8Length(name) + 3
      );
      if (!value.ok) {
        return value;
      }
      return parsed({ kind: "declare", declaration, name, value: value.value });
    }
    return null;
  }

  private parseForEach(
    source: string,
    line: Line,
    indent: number
  ): ParseResult<Statement> {
    const afterKeyword = source.slice(4);
    if (!afterKeyword.endsWith(":")) {
      return parseFailure("expected ':' after for loop header", line.offset);
    }
    const header = afterKeyword.slice(0, -1);
    const separator = header.indexOf(" in ");
    if (separator < 0) {
      return parseFailure(
        "expected `for <identifier> in <array>:`",
        line.offset
      );
    }
    const variableSource = header.slice(0, separator);
    const iterableSource = header.slice(separator + 4);
    const variable = trimRust(variableSource);
    const variableOffset =
      line.offset +
      4 +
      (utf8Length(variableSource) - utf8Length(trimStartRust(variableSource)));
    const iterable = trimRust(iterableSource);
    if (!isIdentifier(variable)) {
      return parseFailure(
        "for loop variable must be an identifier",
        variableOffset
      );
    }
    if (iterable === "") {
      return parseFailure(
        "for loop iterable cannot be empty",
        line.offset + utf8Length(source)
      );
    }
    const expressionOffset =
      line.offset +
      4 +
      utf8Length(variableSource) +
      4 +
      (utf8Length(iterableSource) - utf8Length(trimStartRust(iterableSource)));
    const iterableExpression = parseExpressionAt(iterable, expressionOffset);
    if (!iterableExpression.ok) {
      return iterableExpression;
    }
    const childIndent = this.nextChildIndent(indent, line.offset);
    if (!childIndent.ok) {
      return childIndent;
    }
    const body = this.parseBlock(childIndent.value);
    if (!body.ok) {
      return body;
    }
    return parsed({
      kind: "for_each",
      variable,
      iterable: iterableExpression.value,
      body: body.value,
    });
  }

  private parseIf(
    source: string,
    line: Line,
    indent: number
  ): ParseResult<Statement> {
    const afterKeyword = source.slice(3);
    if (!afterKeyword.endsWith(":")) {
      return parseFailure("expected ':' after if condition", line.offset);
    }
    const condition = parseExpressionAt(
      afterKeyword.slice(0, -1),
      line.offset + 3
    );
    if (!condition.ok) {
      return condition;
    }
    const childIndent = this.nextChildIndent(indent, line.offset);
    if (!childIndent.ok) {
      return childIndent;
    }
    const thenBranch = this.parseBlock(childIndent.value);
    if (!thenBranch.ok) {
      return thenBranch;
    }
    let elseBranch: readonly Statement[] | null = null;
    const elseLine = this.line();
    if (
      elseLine !== undefined &&
      elseLine.indent === indent &&
      trimRust(elseLine.source) === "else:"
    ) {
      this.skip();
      const elseIndent = this.nextChildIndent(indent, elseLine.offset);
      if (!elseIndent.ok) {
        return elseIndent;
      }
      const block = this.parseBlock(elseIndent.value);
      if (!block.ok) {
        return block;
      }
      elseBranch = block.value;
    }
    return parsed({
      kind: "if",
      condition: condition.value,
      thenBranch: thenBranch.value,
      elseBranch,
    });
  }
}

/** Bare calls that stay statements in the returning program form. */
function isContextMutation(expression: Expression): boolean {
  return (
    expression.kind === "call" &&
    (expression.function === "runtime.set" ||
      expression.function === "cursor.set")
  );
}

function parseFunctionHeader(line: Line): ParseResult<FunctionHeader> {
  const source = trimRust(line.source);
  if (!source.startsWith("fn ")) {
    return parseFailure("expected function declaration", line.offset);
  }
  const afterKeyword = source.slice(3);
  if (!afterKeyword.endsWith(":")) {
    return parseFailure("expected ':' after function signature", line.offset);
  }
  let signature = afterKeyword.slice(0, -1);
  let returnType: string | null = null;
  const arrow = signature.indexOf("->");
  if (arrow >= 0) {
    const declared = trimRust(signature.slice(arrow + 2));
    if (!isIdentifier(declared)) {
      return parseFailure(
        "function return type must be a struct name",
        line.offset
      );
    }
    signature = trimEndRust(signature.slice(0, arrow));
    returnType = declared;
  }
  const open = signature.indexOf("(");
  if (open < 0) {
    return parseFailure(
      "expected fn name(...): function signature",
      line.offset
    );
  }
  const rawParameters = signature.slice(open + 1);
  if (!rawParameters.endsWith(")")) {
    return parseFailure("expected ')' after function parameters", line.offset);
  }
  const name = trimRust(signature.slice(0, open));
  if (!isIdentifier(name)) {
    return parseFailure("function name must be an identifier", line.offset);
  }
  const parameterList = rawParameters.slice(0, -1);
  const parameters =
    trimRust(parameterList) === ""
      ? []
      : parameterList.split(",").map((parameter) => trimRust(parameter));
  const seen = new Set<string>();
  for (const parameter of parameters) {
    if (!isIdentifier(parameter)) {
      return parseFailure(
        "function parameters must be identifiers",
        line.offset
      );
    }
    if (seen.has(parameter)) {
      return parseFailure("function parameters must be unique", line.offset);
    }
    seen.add(parameter);
  }
  return parsed({ name, parameters, returnType });
}

/** The struct name of a `struct Name:` header line, otherwise null. */
function structHeader(source: string): string | null {
  const trimmed = trimRust(source);
  if (!trimmed.startsWith("struct ") || !trimmed.endsWith(":")) {
    return null;
  }
  const name = trimRust(trimmed.slice("struct ".length, -1));
  return isIdentifier(name) ? name : null;
}

const FIELD_TYPE_ERROR =
  "field type must be number, decimal, boolean, string, [type], or a struct name";

function parseFieldType(
  source: string,
  offset: number
): ParseResult<FieldType> {
  const trimmed = trimRust(source);
  const nullable = trimmed.endsWith("?");
  const body = nullable ? trimEndRust(trimmed.slice(0, -1)) : trimmed;
  if (body.startsWith("[") && body.endsWith("]")) {
    const items = parseFieldType(body.slice(1, -1), offset);
    if (!items.ok) {
      return items;
    }
    return parsed({ kind: "array", items: items.value, nullable });
  }
  switch (body) {
    case "number":
    case "decimal":
    case "boolean":
    case "string":
      return parsed({ kind: body, nullable });
    default:
      if (isIdentifier(body)) {
        return parsed({ kind: "struct", name: body, nullable });
      }
      return parseFailure(FIELD_TYPE_ERROR, offset);
  }
}

function parseAnnotation(line: Line): ParseResult<Annotation> {
  const source = trimRust(line.source);
  if (!source.startsWith("@")) {
    return parseFailure("expected annotation", line.offset);
  }
  const body = source.slice(1);
  const open = body.indexOf("(");
  if (open < 0) {
    return parseFailure("annotations must use @name(...)", line.offset);
  }
  const name = trimRust(body.slice(0, open));
  if (!isIdentifier(name)) {
    return parseFailure("annotation name must be an identifier", line.offset);
  }
  const afterOpen = body.slice(open + 1);
  if (!afterOpen.endsWith(")")) {
    return parseFailure("expected ')' after annotation arguments", line.offset);
  }
  const parts = splitTopLevelArguments(afterOpen.slice(0, -1));
  if (parts === null) {
    return parseFailure("invalid annotation arguments", 0);
  }
  const annotationArguments: AnnotationArgument[] = [];
  for (const part of parts) {
    if (trimRust(part) === "") {
      continue;
    }
    const named = assignment(part);
    if (named !== null) {
      if (!isIdentifier(named.left)) {
        return parseFailure(
          "annotation argument name must be an identifier",
          line.offset
        );
      }
      const value = parseExpressionAt(named.right, line.offset);
      if (!value.ok) {
        return value;
      }
      annotationArguments.push({ name: named.left, value: value.value });
    } else {
      const value = parseExpressionAt(trimRust(part), line.offset);
      if (!value.ok) {
        return value;
      }
      annotationArguments.push({ name: null, value: value.value });
    }
  }
  return parsed({ name, arguments: annotationArguments });
}

/**
 * Splits annotation arguments at top-level commas, ignoring commas inside
 * quotes and brackets. Null when a quote or bracket is left open.
 */
function splitTopLevelArguments(source: string): string[] | null {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  let start = 0;
  for (let index = 0; index < source.length; index += 1) {
    const character = source.charAt(index);
    if (quote !== null) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }
    switch (character) {
      case "'":
      case '"':
        quote = character;
        break;
      case "(":
      case "[":
      case "{":
        depth += 1;
        break;
      case ")":
      case "]":
      case "}":
        depth = Math.max(0, depth - 1);
        break;
      case ",":
        if (depth === 0) {
          parts.push(source.slice(start, index));
          start = index + 1;
        }
        break;
      default:
        break;
    }
  }
  if (quote !== null || depth !== 0) {
    return null;
  }
  parts.push(source.slice(start));
  return parts;
}

type AssignmentParts = { readonly left: string; readonly right: string };

/**
 * Rust `assignment`: the first `=` outside a string whose neighbours are not
 * `=` splits the line into a trimmed target and a trimmed value.
 */
function assignment(source: string): AssignmentParts | null {
  let quote: string | null = null;
  let escaped = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source.charAt(index);
    if (quote !== null) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
    } else if (character === "=") {
      const before = index > 0 ? source.charAt(index - 1) : "";
      const after = source.charAt(index + 1);
      if (before !== "=" && after !== "=") {
        return {
          left: trimRust(source.slice(0, index)),
          right: trimRust(source.slice(index + 1)),
        };
      }
    }
  }
  return null;
}

/** A dotted identifier path such as `state.levels.count`. */
function isAssignmentTarget(target: string): boolean {
  return target !== "" && target.split(".").every((part) => isIdentifier(part));
}

/** Parses an expression whose source starts at `offset` in the program. */
function parseExpressionAt(
  source: string,
  offset: number
): ParseResult<Expression> {
  const expression = parseExpression(source);
  if (expression.ok) {
    return expression;
  }
  return shiftFailure(expression, offset);
}

function shiftFailure(failure: ParseFailure, offset: number): ParseFailure {
  return parseFailure(failure.error.message, offset + failure.error.offset);
}

/** Rust `str::split_inclusive('\n')`. */
function splitInclusiveLines(source: string): string[] {
  const lines: string[] = [];
  let start = 0;
  for (let index = 0; index < source.length; index += 1) {
    if (source.charCodeAt(index) === LINE_FEED) {
      lines.push(source.slice(start, index + 1));
      start = index + 1;
    }
  }
  if (start < source.length) {
    lines.push(source.slice(start));
  }
  return lines;
}

/** Rust `trim_end_matches(['\n', '\r'])`. */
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
