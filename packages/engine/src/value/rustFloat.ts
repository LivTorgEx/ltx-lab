/**
 * f64 helpers that follow Rust semantics where they differ from JavaScript.
 *
 * - `formatF64` is Rust's `Display` for `f64`: the shortest round-trip digits,
 *   always written without an exponent (`1e21` prints as
 *   "1000000000000000000000", `1e-7` as "0.0000001"), and `-0` prints as "-0".
 * - `roundHalfAwayFromZero` is Rust's `f64::round` (JavaScript `Math.round`
 *   rounds halves toward +infinity).
 * - `powi` is Rust's `f64::powi` (LLVM `__powidf2`: square-and-multiply).
 */

/** Rust `f64::fmt::Display`. */
export function formatF64(value: number): string {
  if (Number.isNaN(value)) {
    return "NaN";
  }
  if (value === Infinity) {
    return "inf";
  }
  if (value === -Infinity) {
    return "-inf";
  }
  if (value === 0) {
    return Object.is(value, -0) ? "-0" : "0";
  }
  const sign = value < 0 ? "-" : "";
  const { digits, pointIndex } = shortestDigits(Math.abs(value));
  return `${sign}${placeDecimalPoint(digits, pointIndex)}`;
}

/** Rust `f64::round`: halfway values round away from zero. */
export function roundHalfAwayFromZero(value: number): number {
  if (!Number.isFinite(value)) {
    return value;
  }
  const rounded = Math.round(Math.abs(value));
  return value < 0 || Object.is(value, -0) ? -rounded : rounded;
}

/**
 * Rust `f64::powi` at run time (compiler-rt `__powidf2`): binary
 * exponentiation with one rounding per multiplication.
 */
export function powi(base: number, exponent: number): number {
  if (!Number.isInteger(exponent)) {
    throw new RangeError(`powi exponent must be an integer, got ${exponent}`);
  }
  const reciprocal = exponent < 0;
  let remaining = exponent;
  let factor = base;
  let result = 1;
  for (;;) {
    if (remaining % 2 !== 0) {
      result *= factor;
    }
    remaining = Math.trunc(remaining / 2);
    if (remaining === 0) {
      break;
    }
    factor *= factor;
  }
  return reciprocal ? 1 / result : result;
}

/**
 * Splits a positive finite number into its shortest round-trip significant
 * digits (no leading or trailing zeros) and the position of the decimal point
 * relative to the first digit. JavaScript's `Number#toString` produces the
 * same shortest digits as Rust's float formatter; only the layout differs.
 */
function shortestDigits(value: number): { digits: string; pointIndex: number } {
  const text = String(value);
  const exponentAt = text.indexOf("e");
  const mantissa = exponentAt === -1 ? text : text.slice(0, exponentAt);
  const exponent = exponentAt === -1 ? 0 : Number(text.slice(exponentAt + 1));
  const dotAt = mantissa.indexOf(".");
  const integerPart = dotAt === -1 ? mantissa : mantissa.slice(0, dotAt);
  const fractionPart = dotAt === -1 ? "" : mantissa.slice(dotAt + 1);
  const allDigits = `${integerPart}${fractionPart}`;
  let start = 0;
  while (start < allDigits.length - 1 && allDigits.charAt(start) === "0") {
    start += 1;
  }
  let end = allDigits.length;
  while (end > start + 1 && allDigits.charAt(end - 1) === "0") {
    end -= 1;
  }
  return {
    digits: allDigits.slice(start, end),
    pointIndex: integerPart.length + exponent - start,
  };
}

function placeDecimalPoint(digits: string, pointIndex: number): string {
  if (pointIndex <= 0) {
    return `0.${"0".repeat(-pointIndex)}${digits}`;
  }
  if (pointIndex >= digits.length) {
    return `${digits}${"0".repeat(pointIndex - digits.length)}`;
  }
  return `${digits.slice(0, pointIndex)}.${digits.slice(pointIndex)}`;
}
