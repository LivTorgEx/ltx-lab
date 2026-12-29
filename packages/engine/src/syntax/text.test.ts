import test from "node:test";
import assert from "node:assert/strict";

import {
  isIdentifier,
  isRustWhitespace,
  trimEndRust,
  trimRust,
  trimStartRust,
  utf8Length,
} from "./text";

test("whitespace is the Unicode White_Space set, not the JavaScript one", () => {
  // U+0085 is White_Space in Rust; JavaScript `trim` keeps it.
  assert.equal(isRustWhitespace(0x85), true);
  assert.equal(trimRust("\u0085x\u0085"), "x");
  assert.equal("\u0085x".trim(), "\u0085x");
  // U+FEFF is not White_Space; JavaScript `trim` strips it.
  assert.equal(isRustWhitespace(0xfeff), false);
  assert.equal(trimRust("\ufeffx"), "\ufeffx");
  assert.equal("\ufeffx".trim(), "x");
  for (const codePoint of [
    0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0xa0, 0x1680, 0x2000, 0x200a, 0x2028,
    0x2029, 0x202f, 0x205f, 0x3000,
  ]) {
    assert.equal(isRustWhitespace(codePoint), true, codePoint.toString(16));
  }
  for (const codePoint of [0x08, 0x0e, 0x1f, 0x200b, 0x180e, 0x41]) {
    assert.equal(isRustWhitespace(codePoint), false, codePoint.toString(16));
  }
});

test("trim helpers strip only their side", () => {
  assert.equal(trimStartRust(" \t x \u3000"), "x \u3000");
  assert.equal(trimEndRust(" \t x \u3000"), " \t x");
  assert.equal(trimRust("\u3000 \n"), "");
});

test("utf8Length counts UTF-8 bytes", () => {
  assert.equal(utf8Length(""), 0);
  assert.equal(utf8Length("abc"), 3);
  assert.equal(utf8Length("é"), 2);
  assert.equal(utf8Length("€"), 3);
  assert.equal(utf8Length("😀"), 4);
  assert.equal(utf8Length("a€😀"), 8);
  // A lone surrogate counts as its U+FFFD replacement.
  assert.equal(utf8Length("\ud800"), 3);
});

test("identifiers are ASCII letters, digits and underscores", () => {
  for (const name of ["a", "_", "_a1", "price", "Swing", "x2_y"]) {
    assert.equal(isIdentifier(name), true, name);
  }
  for (const name of ["", "1a", "a.b", "x-1", "$a", "é", "a b"]) {
    assert.equal(isIdentifier(name), false, name);
  }
});
