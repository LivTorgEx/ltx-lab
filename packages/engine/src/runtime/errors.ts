/**
 * Engine errors (Rust `AstError` and `QuantflowError`), as one discriminated
 * union keyed by `kind`:
 *
 * - `parse`: the source does not parse; `offset` is a UTF-8 byte offset.
 * - `compile`: the program parses but is rejected before it runs (missing
 *   `fn main`, duplicate functions, user-function arity, static checks).
 * - `runtime`: evaluation failed (type rules, missing paths, budgets, host
 *   function errors).
 * - `raised`: the program ran `return Err("message")`.
 * - `unsupported`: the program needs a feature the browser engine does not
 *   provide.
 *
 * Messages are the inner texts. Rust prefixes nested errors ("runtime error:
 * AST error: ..."); the browser keeps the structured kind instead and
 * `formatEngineError` renders one readable line.
 */
import { assertNever } from "../assertNever";
import { formatParseError } from "../syntax/errors";
import type { ParseError } from "../syntax/errors";
import type { ValueResult } from "../value/result";

export type ParseEngineError = {
  readonly kind: "parse";
  readonly message: string;
  /** UTF-8 byte offset into the parsed source. */
  readonly offset: number;
};

export type CompileEngineError = {
  readonly kind: "compile";
  readonly message: string;
};

export type RuntimeEngineError = {
  readonly kind: "runtime";
  readonly message: string;
};

export type RaisedEngineError = {
  readonly kind: "raised";
  /** The string passed to `Err(...)`. */
  readonly message: string;
};

export type UnsupportedEngineError = {
  readonly kind: "unsupported";
  /** A stable feature name such as `modules`. */
  readonly feature: string;
  readonly message: string;
};

export type EngineError =
  | ParseEngineError
  | CompileEngineError
  | RuntimeEngineError
  | RaisedEngineError
  | UnsupportedEngineError;

export type EngineErrorKind = EngineError["kind"];

export type EngineResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: EngineError };

export function engineOk<T>(value: T): EngineResult<T> {
  return { ok: true, value };
}

export function engineFail<T>(error: EngineError): EngineResult<T> {
  return { ok: false, error };
}

export function engineErrorFromParse(error: ParseError): ParseEngineError {
  return { kind: "parse", message: error.message, offset: error.offset };
}

export function compileError(message: string): CompileEngineError {
  return { kind: "compile", message };
}

export function runtimeError(message: string): RuntimeEngineError {
  return { kind: "runtime", message };
}

export function raisedError(message: string): RaisedEngineError {
  return { kind: "raised", message };
}

export function unsupportedError(
  feature: string,
  message: string
): UnsupportedEngineError {
  return { kind: "unsupported", feature, message };
}

/** A failed result carrying a `runtime` error. */
export function runtimeFailure<T>(message: string): EngineResult<T> {
  return { ok: false, error: runtimeError(message) };
}

/** Lifts a value-level result; its failure message becomes a runtime error. */
export function fromValueResult<T>(result: ValueResult<T>): EngineResult<T> {
  return result.ok ? result : runtimeFailure(result.message);
}

/**
 * One readable line per error. Parse errors keep the live "at byte N" form
 * and raised errors the live "program returned an error: ..." form.
 */
export function formatEngineError(error: EngineError): string {
  switch (error.kind) {
    case "parse":
      return formatParseError(error);
    case "raised":
      return `program returned an error: ${error.message}`;
    case "compile":
    case "runtime":
    case "unsupported":
      return error.message;
    default:
      return assertNever(error);
  }
}
