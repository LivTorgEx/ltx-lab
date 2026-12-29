/** Expression tokens (Rust `ast::parser::token`). */
import type { BinaryOperator, Literal, UnaryOperator } from "./ast";

export type PunctuationKind =
  | "open_paren"
  | "close_paren"
  | "open_brace"
  | "close_brace"
  | "open_bracket"
  | "close_bracket"
  | "dot"
  | "colon"
  | "comma"
  | "assign"
  | "end";

/** Every token carries the UTF-8 byte offset where it starts. */
export type Token =
  | {
      readonly kind: "literal";
      readonly literal: Literal;
      readonly offset: number;
    }
  | { readonly kind: "path"; readonly path: string; readonly offset: number }
  | {
      readonly kind: "operator";
      readonly operator: BinaryOperator;
      readonly offset: number;
    }
  | {
      readonly kind: "unary";
      readonly operator: UnaryOperator;
      readonly offset: number;
    }
  | { readonly kind: PunctuationKind; readonly offset: number };

export type TokenKind = Token["kind"];
