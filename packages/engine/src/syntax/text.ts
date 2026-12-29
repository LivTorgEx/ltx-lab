/**
 * String helpers that follow Rust `str`/`char` semantics where they differ
 * from JavaScript. The parser reports UTF-8 byte offsets, as the live parser
 * does, so every length used in offset arithmetic is a UTF-8 byte length.
 *
 * - Whitespace is the Unicode `White_Space` property (Rust `char::is_whitespace`
 *   and `str::trim`). JavaScript `trim` also strips U+FEFF and keeps U+0085.
 * - A lone UTF-16 surrogate (impossible in a Rust string) counts as the three
 *   bytes of its U+FFFD replacement.
 */

/** Rust `char::is_whitespace` (Unicode `White_Space`). */
export function isRustWhitespace(codePoint: number): boolean {
  if (codePoint >= 0x09 && codePoint <= 0x0d) {
    return true;
  }
  if (codePoint >= 0x2000 && codePoint <= 0x200a) {
    return true;
  }
  switch (codePoint) {
    case 0x20:
    case 0x85:
    case 0xa0:
    case 0x1680:
    case 0x2028:
    case 0x2029:
    case 0x202f:
    case 0x205f:
    case 0x3000:
      return true;
    default:
      return false;
  }
}

// Every White_Space code point is in the BMP and is not a surrogate, so the
// trim helpers can scan UTF-16 units.

/** Rust `str::trim_start`. */
export function trimStartRust(text: string): string {
  let start = 0;
  while (start < text.length && isRustWhitespace(text.charCodeAt(start))) {
    start += 1;
  }
  return text.slice(start);
}

/** Rust `str::trim_end`. */
export function trimEndRust(text: string): string {
  let end = text.length;
  while (end > 0 && isRustWhitespace(text.charCodeAt(end - 1))) {
    end -= 1;
  }
  return text.slice(0, end);
}

/** Rust `str::trim`. */
export function trimRust(text: string): string {
  return trimStartRust(trimEndRust(text));
}

/** UTF-8 length of one code point. */
export function codePointByteLength(codePoint: number): number {
  if (codePoint < 0x80) {
    return 1;
  }
  if (codePoint < 0x800) {
    return 2;
  }
  if (codePoint < 0x10000) {
    return 3;
  }
  return 4;
}

/** UTF-8 byte length of a string (Rust `str::len`). */
export function utf8Length(text: string): number {
  let bytes = 0;
  let index = 0;
  while (index < text.length) {
    const codePoint = text.codePointAt(index) ?? 0;
    bytes += codePointByteLength(codePoint);
    index += codePoint > 0xffff ? 2 : 1;
  }
  return bytes;
}

export function isAsciiDigit(codePoint: number): boolean {
  return codePoint >= 0x30 && codePoint <= 0x39;
}

export function isAsciiAlphabetic(codePoint: number): boolean {
  return (
    (codePoint >= 0x41 && codePoint <= 0x5a) ||
    (codePoint >= 0x61 && codePoint <= 0x7a)
  );
}

export function isAsciiAlphanumeric(codePoint: number): boolean {
  return isAsciiAlphabetic(codePoint) || isAsciiDigit(codePoint);
}

const UNDERSCORE = 0x5f;

/**
 * An ASCII identifier: a letter or `_`, then letters, digits or `_` (Rust
 * `is_identifier` / `valid_identifier`).
 */
export function isIdentifier(text: string): boolean {
  if (text.length === 0) {
    return false;
  }
  const first = text.charCodeAt(0);
  if (!isAsciiAlphabetic(first) && first !== UNDERSCORE) {
    return false;
  }
  for (let index = 1; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (!isAsciiAlphanumeric(unit) && unit !== UNDERSCORE) {
      return false;
    }
  }
  return true;
}
