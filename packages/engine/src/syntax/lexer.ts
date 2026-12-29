/**
 * Expression lexer (Rust `ast::parser::lexer`).
 *
 * - Whitespace (Unicode `White_Space`) separates tokens.
 * - A path starts with a letter, `_` or `$` and continues with
 *   `[A-Za-z0-9_.$-]`, so `ta.ema`, `$.bot.config.margin`, `arr.0` and `x-1`
 *   are each one path token. Subtraction needs spaces around `-`.
 * - The words `and`, `or`, `not`, `true`/`True`, `false`/`False` and
 *   `null`/`None` are operators and literals.
 * - A `.` outside a path is a member-access dot only when a letter or `_`
 *   follows (`f(x).value`, `a[0].b`); otherwise it starts a number (`.5`).
 * - Numbers are digits with `.` and an optional exponent, parsed as finite
 *   f64. Strings use `'` or `"` with the escapes `\n \r \t \\ \' \"` only.
 *
 * Offsets are UTF-8 byte offsets into `source`.
 */
import { parseFailure, parsed } from "./errors";
import {
  codePointByteLength,
  isAsciiAlphabetic,
  isAsciiAlphanumeric,
  isAsciiDigit,
  isRustWhitespace,
} from "./text";
import type { BinaryOperator, Literal } from "./ast";
import type { ParseResult } from "./errors";
import type { PunctuationKind, Token } from "./token";

/** Rust `f64::from_str` grammar for the characters a number token can hold. */
const NUMBER_PATTERN = /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;

const DOLLAR = 0x24;
const PLUS = 0x2b;
const MINUS = 0x2d;
const DOT = 0x2e;
const UPPER_E = 0x45;
const UNDERSCORE = 0x5f;
const LOWER_E = 0x65;

export function tokenize(source: string): ParseResult<readonly Token[]> {
  return new Lexer(source).tokenize();
}

class Lexer {
  private readonly source: string;
  /** UTF-16 index of the next character. */
  private index = 0;
  /** UTF-8 byte offset of the next character. */
  private offset = 0;

  constructor(source: string) {
    this.source = source;
  }

  tokenize(): ParseResult<readonly Token[]> {
    const tokens: Token[] = [];
    for (;;) {
      const character = this.peek();
      if (character === null) {
        break;
      }
      if (isRustWhitespace(character)) {
        this.advance();
        continue;
      }
      const token = this.token(character);
      if (!token.ok) {
        return token;
      }
      tokens.push(token.value);
    }
    tokens.push({ kind: "end", offset: this.offset });
    return parsed(tokens);
  }

  private token(character: number): ParseResult<Token> {
    const offset = this.offset;
    switch (String.fromCodePoint(character)) {
      case "(":
        return this.punctuation("open_paren");
      case ")":
        return this.punctuation("close_paren");
      case "{":
        return this.punctuation("open_brace");
      case "}":
        return this.punctuation("close_brace");
      case "[":
        return this.punctuation("open_bracket");
      case "]":
        return this.punctuation("close_bracket");
      case ":":
        return this.punctuation("colon");
      case ",":
        return this.punctuation("comma");
      case ".":
        if (this.dotStartsMember()) {
          return this.punctuation("dot");
        }
        return this.numberToken();
      case "+":
        return this.operator("add");
      case "-":
        return this.operator("subtract");
      case "*":
        return this.operator("multiply");
      case "/":
        return this.operator("divide");
      case "!":
        this.advance();
        if (this.consume("=")) {
          return parsed({ kind: "operator", operator: "not_equal", offset });
        }
        return parsed({ kind: "unary", operator: "not", offset });
      case "=":
        this.advance();
        if (this.consume("=")) {
          return parsed({ kind: "operator", operator: "equal", offset });
        }
        return parsed({ kind: "assign", offset });
      case ">":
        this.advance();
        return parsed({
          kind: "operator",
          operator: this.consume("=") ? "greater_equal" : "greater",
          offset,
        });
      case "<":
        this.advance();
        return parsed({
          kind: "operator",
          operator: this.consume("=") ? "less_equal" : "less",
          offset,
        });
      case "&":
        this.advance();
        if (!this.consume("&")) {
          return parseFailure("expected '&' after '&'", this.offset);
        }
        return parsed({ kind: "operator", operator: "and", offset });
      case "|":
        this.advance();
        if (!this.consume("|")) {
          return parseFailure("expected '|' after '|'", this.offset);
        }
        return parsed({ kind: "operator", operator: "or", offset });
      case '"':
      case "'": {
        const value = this.stringLiteral();
        if (!value.ok) {
          return value;
        }
        return parsed({
          kind: "literal",
          literal: { kind: "string", value: value.value },
          offset,
        });
      }
      default:
        if (isAsciiDigit(character)) {
          return this.numberToken();
        }
        if (
          character === DOLLAR ||
          isAsciiAlphabetic(character) ||
          character === UNDERSCORE
        ) {
          return parsed(this.pathToken());
        }
        return parseFailure("unexpected character", offset);
    }
  }

  private punctuation(kind: PunctuationKind): ParseResult<Token> {
    const offset = this.offset;
    this.advance();
    return parsed({ kind, offset });
  }

  private operator(operator: BinaryOperator): ParseResult<Token> {
    const offset = this.offset;
    this.advance();
    return parsed({ kind: "operator", operator, offset });
  }

  /** A `.` is a member dot when an ASCII letter or `_` follows it. */
  private dotStartsMember(): boolean {
    const next = this.source.codePointAt(this.index + 1);
    return (
      next !== undefined && (isAsciiAlphabetic(next) || next === UNDERSCORE)
    );
  }

  private stringLiteral(): ParseResult<string> {
    const quote = this.advance();
    const start = this.offset;
    let escaped = false;
    let value = "";
    for (;;) {
      const character = this.advance();
      if (character === null) {
        break;
      }
      const text = String.fromCodePoint(character);
      if (escaped) {
        switch (text) {
          case "n":
            value += "\n";
            break;
          case "r":
            value += "\r";
            break;
          case "t":
            value += "\t";
            break;
          case "\\":
          case "'":
          case '"':
            value += text;
            break;
          default:
            return parseFailure(`unsupported escape \\${text}`, start);
        }
        escaped = false;
      } else if (text === "\\") {
        escaped = true;
      } else if (character === quote) {
        return parsed(value);
      } else {
        value += text;
      }
    }
    return parseFailure("unterminated string literal", start);
  }

  private numberToken(): ParseResult<Token> {
    const offset = this.offset;
    const startIndex = this.index;
    let hasDigit = false;
    let hasExponent = false;
    for (;;) {
      const character = this.peek();
      if (character === null) {
        break;
      }
      if (isAsciiDigit(character)) {
        hasDigit = true;
        this.advance();
      } else if (character === DOT && !hasExponent) {
        this.advance();
      } else if (
        (character === LOWER_E || character === UPPER_E) &&
        !hasExponent
      ) {
        hasExponent = true;
        this.advance();
        const sign = this.peek();
        if (sign === PLUS || sign === MINUS) {
          this.advance();
        }
      } else {
        break;
      }
    }
    if (!hasDigit) {
      return parseFailure("invalid numeric literal", offset);
    }
    const text = this.source.slice(startIndex, this.index);
    if (!NUMBER_PATTERN.test(text)) {
      return parseFailure("invalid numeric literal", offset);
    }
    const value = Number(text);
    if (!Number.isFinite(value)) {
      return parseFailure(
        "numeric literal is outside the supported range",
        offset
      );
    }
    const literal: Literal = { kind: "number", value };
    return parsed({ kind: "literal", literal, offset });
  }

  private pathToken(): Token {
    const offset = this.offset;
    const startIndex = this.index;
    for (;;) {
      const character = this.peek();
      if (
        character !== null &&
        (isAsciiAlphanumeric(character) ||
          character === UNDERSCORE ||
          character === MINUS ||
          character === DOT ||
          character === DOLLAR)
      ) {
        this.advance();
      } else {
        break;
      }
    }
    const path = this.source.slice(startIndex, this.index);
    switch (path) {
      case "true":
      case "True":
        return {
          kind: "literal",
          literal: { kind: "boolean", value: true },
          offset,
        };
      case "false":
      case "False":
        return {
          kind: "literal",
          literal: { kind: "boolean", value: false },
          offset,
        };
      case "null":
      case "None":
        return { kind: "literal", literal: { kind: "null" }, offset };
      case "and":
        return { kind: "operator", operator: "and", offset };
      case "or":
        return { kind: "operator", operator: "or", offset };
      case "not":
        return { kind: "unary", operator: "not", offset };
      default:
        return { kind: "path", path, offset };
    }
  }

  private peek(): number | null {
    if (this.index >= this.source.length) {
      return null;
    }
    return this.source.codePointAt(this.index) ?? null;
  }

  private advance(): number | null {
    const character = this.peek();
    if (character === null) {
      return null;
    }
    this.index += character > 0xffff ? 2 : 1;
    this.offset += codePointByteLength(character);
    return character;
  }

  private consume(expected: string): boolean {
    const character = this.peek();
    if (character !== null && String.fromCodePoint(character) === expected) {
      this.advance();
      return true;
    }
    return false;
  }
}
