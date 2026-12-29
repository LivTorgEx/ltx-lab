/**
 * Parse errors (Rust `AstError::Parse`). `offset` is a UTF-8 byte offset into
 * the parsed source, exactly as the live parser reports it; `lineColumn` turns
 * it into a line and column for the UI.
 */
import { codePointByteLength } from "./text";

export type ParseError = {
  readonly message: string;
  /** UTF-8 byte offset into the parsed source. */
  readonly offset: number;
};

export type ParseSuccess<T> = { readonly ok: true; readonly value: T };
export type ParseFailure = { readonly ok: false; readonly error: ParseError };
export type ParseResult<T> = ParseSuccess<T> | ParseFailure;

export function parsed<T>(value: T): ParseSuccess<T> {
  return { ok: true, value };
}

export function parseFailure(message: string, offset: number): ParseFailure {
  return { ok: false, error: { message, offset } };
}

/** The live error text (Rust `AstError` Display): "<message> at byte <n>". */
export function formatParseError(error: ParseError): string {
  return `${error.message} at byte ${error.offset}`;
}

export type SourceLocation = {
  /** 1-based line number. */
  readonly line: number;
  /** 1-based column, counted in Unicode code points. */
  readonly column: number;
  /** UTF-16 index into the source string, for editor selections. */
  readonly index: number;
};

const LINE_FEED = 0x0a;

/**
 * Converts a UTF-8 byte offset into a line and column. An offset inside a
 * multi-byte character points at that character; an offset past the end
 * points at the end of the source.
 */
export function lineColumn(source: string, offset: number): SourceLocation {
  let line = 1;
  let column = 1;
  let index = 0;
  let bytes = 0;
  while (index < source.length) {
    const codePoint = source.codePointAt(index) ?? 0;
    const width = codePointByteLength(codePoint);
    if (bytes + width > offset) {
      break;
    }
    bytes += width;
    index += codePoint > 0xffff ? 2 : 1;
    if (codePoint === LINE_FEED) {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column, index };
}
