/**
 * Expression parser (Rust `ast::parser::expression`).
 *
 * Binary precedence, lowest to highest, all left-associative:
 *   `||`/`or` = 1, `&&`/`and` = 2, `==` `!=` = 3, `>` `>=` `<` `<=` = 4,
 *   `+` `-` = 5, `*` `/` = 6.
 * Unary `!`/`not`/`-` parses its operand at 7, so `not a == b` is
 * `(not a) == b`. The Python-style `a if c else b` exists only at the lowest
 * level and nests to the right through its else branch. Postfix `[index]` and
 * `.name` repeat. `Name{field: value}` is a struct literal. Named call
 * arguments (`k=v`) follow the positional ones and are packed into one
 * trailing `$named_arguments` struct.
 */
import { NAMED_ARGUMENTS_TYPE } from "./ast";
import { parseFailure, parsed } from "./errors";
import { tokenize } from "./lexer";
import { isIdentifier, trimRust } from "./text";
import { assertNever } from "../assertNever";
import type { BinaryOperator, Expression, StructLiteralField } from "./ast";
import type { ParseFailure, ParseResult } from "./errors";
import type { Token } from "./token";

/** Precedence of a unary operand; above every binary operator. */
const UNARY_PRECEDENCE = 7;

/** Rust `ast::parser::parse`: one standalone expression. */
export function parseExpression(source: string): ParseResult<Expression> {
  if (trimRust(source) === "") {
    return parseFailure("expression cannot be empty", 0);
  }
  const tokens = tokenize(source);
  if (!tokens.ok) {
    return tokens;
  }
  const parser = new ExpressionParser(tokens.value);
  const expression = parser.expression(0);
  if (!expression.ok) {
    return expression;
  }
  if (parser.current().kind !== "end") {
    return parser.error("unexpected token after expression");
  }
  return expression;
}

export function binaryPrecedence(operator: BinaryOperator): number {
  switch (operator) {
    case "or":
      return 1;
    case "and":
      return 2;
    case "equal":
    case "not_equal":
      return 3;
    case "greater":
    case "greater_equal":
    case "less":
    case "less_equal":
      return 4;
    case "add":
    case "subtract":
      return 5;
    case "multiply":
    case "divide":
      return 6;
    default:
      return assertNever(operator);
  }
}

class ExpressionParser {
  private readonly tokens: readonly Token[];
  private position = 0;

  constructor(tokens: readonly Token[]) {
    this.tokens = tokens;
  }

  expression(minimumPrecedence: number): ParseResult<Expression> {
    const prefix = this.prefix();
    if (!prefix.ok) {
      return prefix;
    }
    let left = prefix.value;
    for (;;) {
      const token = this.current();
      if (token.kind !== "operator") {
        break;
      }
      const precedence = binaryPrecedence(token.operator);
      if (precedence < minimumPrecedence) {
        break;
      }
      this.advance();
      const right = this.expression(precedence + 1);
      if (!right.ok) {
        return right;
      }
      left = {
        kind: "binary",
        left,
        operator: token.operator,
        right: right.value,
      };
    }
    if (minimumPrecedence === 0 && this.currentIsWord("if")) {
      this.advance();
      const condition = this.expression(0);
      if (!condition.ok) {
        return condition;
      }
      if (!this.currentIsWord("else")) {
        return this.error("expected 'else' in conditional expression");
      }
      this.advance();
      const valueIfFalse = this.expression(0);
      if (!valueIfFalse.ok) {
        return valueIfFalse;
      }
      left = {
        kind: "conditional",
        valueIfTrue: left,
        condition: condition.value,
        valueIfFalse: valueIfFalse.value,
      };
    }
    return parsed(left);
  }

  private prefix(): ParseResult<Expression> {
    const token = this.current();
    if (token.kind === "unary") {
      this.advance();
      const operand = this.expression(UNARY_PRECEDENCE);
      if (!operand.ok) {
        return operand;
      }
      return parsed({
        kind: "unary",
        operator: token.operator,
        operand: operand.value,
      });
    }
    if (token.kind === "operator" && token.operator === "subtract") {
      this.advance();
      const operand = this.expression(UNARY_PRECEDENCE);
      if (!operand.ok) {
        return operand;
      }
      return parsed({
        kind: "unary",
        operator: "negate",
        operand: operand.value,
      });
    }
    const primary = this.primary();
    if (!primary.ok) {
      return primary;
    }
    return this.postfix(primary.value);
  }

  private postfix(start: Expression): ParseResult<Expression> {
    let value = start;
    for (;;) {
      const token = this.current();
      if (token.kind === "open_bracket") {
        this.advance();
        const index = this.expression(0);
        if (!index.ok) {
          return index;
        }
        if (this.current().kind !== "close_bracket") {
          return this.error("expected ']' after index");
        }
        this.advance();
        value = { kind: "index", value, index: index.value };
      } else if (token.kind === "dot") {
        this.advance();
        const name = this.current();
        if (name.kind !== "path" || !isIdentifier(name.path)) {
          return this.error("expected property name after '.'");
        }
        this.advance();
        value = { kind: "member", value, name: name.path };
      } else {
        return parsed(value);
      }
    }
  }

  private primary(): ParseResult<Expression> {
    const token = this.current();
    switch (token.kind) {
      case "open_bracket":
        this.advance();
        return this.arrayLiteral();
      case "literal":
        this.advance();
        return parsed({ kind: "literal", literal: token.literal });
      case "path":
        this.advance();
        if (this.current().kind === "open_brace") {
          this.advance();
          return this.structLiteral(token.path);
        }
        if (this.current().kind !== "open_paren") {
          return parsed({ kind: "path", path: token.path });
        }
        this.advance();
        return this.call(token.path);
      case "open_paren": {
        this.advance();
        const expression = this.expression(0);
        if (!expression.ok) {
          return expression;
        }
        if (this.current().kind !== "close_paren") {
          return this.error("expected ')'");
        }
        this.advance();
        return expression;
      }
      default:
        return this.error("expected expression");
    }
  }

  /** After `[`: values separated by commas, a trailing comma allowed. */
  private arrayLiteral(): ParseResult<Expression> {
    const items: Expression[] = [];
    if (this.current().kind !== "close_bracket") {
      for (;;) {
        const item = this.expression(0);
        if (!item.ok) {
          return item;
        }
        items.push(item.value);
        if (this.current().kind !== "comma") {
          break;
        }
        this.advance();
        if (this.current().kind === "close_bracket") {
          break;
        }
      }
    }
    if (this.current().kind !== "close_bracket") {
      return this.error("expected ']' after array values");
    }
    this.advance();
    return parsed({ kind: "array", items });
  }

  /** After `Name{`: `field: value` pairs; duplicate fields are rejected. */
  private structLiteral(typeName: string): ParseResult<Expression> {
    const fields: StructLiteralField[] = [];
    if (this.current().kind !== "close_brace") {
      for (;;) {
        const field = this.current();
        if (field.kind !== "path" || !isIdentifier(field.path)) {
          return this.error("expected a struct field name");
        }
        this.advance();
        if (this.current().kind !== "colon") {
          return this.error("expected ':' after struct field name");
        }
        this.advance();
        const value = this.expression(0);
        if (!value.ok) {
          return value;
        }
        const name = field.path;
        if (fields.some((existing) => existing.name === name)) {
          return this.error(`duplicate struct field \`${name}\``);
        }
        fields.push({ name, value: value.value });
        if (this.current().kind !== "comma") {
          break;
        }
        this.advance();
        if (this.current().kind === "close_brace") {
          break;
        }
      }
    }
    if (this.current().kind !== "close_brace") {
      return this.error("expected '}' after struct fields");
    }
    this.advance();
    return parsed({ kind: "struct", typeName, fields });
  }

  /** After `name(`: positional arguments, then named `k=v` arguments. */
  private call(name: string): ParseResult<Expression> {
    const args: Expression[] = [];
    const namedArguments: StructLiteralField[] = [];
    let namedArgumentsStarted = false;
    if (this.current().kind !== "close_paren") {
      for (;;) {
        const token = this.current();
        const next = this.tokens[this.position + 1];
        if (
          token.kind === "path" &&
          isIdentifier(token.path) &&
          next !== undefined &&
          next.kind === "assign"
        ) {
          namedArgumentsStarted = true;
          this.advance();
          this.advance();
          const value = this.expression(0);
          if (!value.ok) {
            return value;
          }
          const argument = token.path;
          if (namedArguments.some((existing) => existing.name === argument)) {
            return this.error(`duplicate named argument \`${argument}\``);
          }
          namedArguments.push({ name: argument, value: value.value });
        } else {
          if (namedArgumentsStarted) {
            return this.error(
              "positional arguments must precede named arguments"
            );
          }
          const value = this.expression(0);
          if (!value.ok) {
            return value;
          }
          args.push(value.value);
        }
        if (this.current().kind !== "comma") {
          break;
        }
        this.advance();
        if (this.current().kind === "close_paren") {
          break;
        }
      }
    }
    if (this.current().kind !== "close_paren") {
      return this.error("expected ')' after function arguments");
    }
    this.advance();
    if (namedArguments.length > 0) {
      args.push({
        kind: "struct",
        typeName: NAMED_ARGUMENTS_TYPE,
        fields: namedArguments,
      });
    }
    return parsed({ kind: "call", function: name, arguments: args });
  }

  current(): Token {
    const token = this.tokens[this.position];
    if (token !== undefined) {
      return token;
    }
    // The lexer always ends the list with an `end` token and the parser never
    // advances past it; this keeps the lookup total.
    const last = this.tokens[this.tokens.length - 1];
    return { kind: "end", offset: last === undefined ? 0 : last.offset };
  }

  error(message: string): ParseFailure {
    return parseFailure(message, this.current().offset);
  }

  private currentIsWord(word: string): boolean {
    const token = this.current();
    return token.kind === "path" && token.path === word;
  }

  private advance(): void {
    this.position += 1;
  }
}
