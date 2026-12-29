/**
 * 96-bit decimal number with rust_decimal 1.43 semantics, built on native
 * BigInt (zero dependencies).
 *
 * A value is `mantissa / 10^scale` with |mantissa| < 2^96 and 0 <= scale <= 28.
 * The scale is part of the value's identity for display: `1.50` stays `1.50`.
 * Equality and ordering are numeric (`1.5` equals `1.50`).
 *
 * Arithmetic follows rust_decimal:
 * - add/sub align to the larger scale; mul adds the scales; a result that does
 *   not fit 96 bits (or a scale above 28) is rounded half-to-even to fewer
 *   fractional digits, and fails with overflow only when no fractional digit
 *   is left to drop.
 * - div produces up to 28 fractional digits (rounded half-to-even) and then
 *   trims trailing zeros the way rust_decimal's `unscale` does.
 * - rem keeps the dividend's sign.
 * - A zero operand short-circuits exactly as in rust_decimal (`0 * x` is a
 *   scale-0 zero, `x + 0` is `x`).
 *
 * Differences from rust_decimal: there is no negative zero (BigInt has none),
 * so results that rust_decimal would print as "-0" print as "0".
 */
import { assertNever } from "../assertNever";
import { powi, roundHalfAwayFromZero } from "./rustFloat";
import { fail, ok } from "./result";
import type { Ordering } from "./ordering";
import type { ValueResult } from "./result";

const ZERO_N = BigInt(0);
const ONE_N = BigInt(1);
const TWO_N = BigInt(2);
const FIVE_N = BigInt(5);
const TEN_N = BigInt(10);
const UINT32_N = BigInt(0x100000000);
const LOW_32_BITS_N = UINT32_N - ONE_N;
/** 2^52: the implicit leading bit of a normal f64 significand. */
const F64_HIDDEN_BIT = UINT32_N * BigInt(0x100000);

/** 2^96: the first magnitude that no longer fits the 96-bit mantissa. */
const MANTISSA_LIMIT = UINT32_N * UINT32_N * UINT32_N;
/** 2^95: the top bit of the 96-bit mantissa. */
const MANTISSA_TOP_BIT = MANTISSA_LIMIT / TWO_N;
const MAX_MANTISSA = MANTISSA_LIMIT - ONE_N;
const MAX_SCALE = 28;

/** rust_decimal `WILL_OVERFLOW_U64` = u64::MAX / 10 - u8::MAX. */
const WILL_OVERFLOW_U64 = BigInt("1844674407370954906");
/** rust_decimal `BYTES_TO_OVERFLOW_U64`. */
const BYTES_TO_OVERFLOW_U64 = 18;

const POWERS_OF_TEN: bigint[] = [];
{
  let power = ONE_N;
  for (let exponent = 0; exponent <= 64; exponent += 1) {
    POWERS_OF_TEN.push(power);
    power *= TEN_N;
  }
}

/** 10^exponent as a BigInt (exponent >= 0). */
function pow10(exponent: number): bigint {
  const cached = POWERS_OF_TEN[exponent];
  if (cached !== undefined) {
    return cached;
  }
  let power = ONE_N;
  for (let index = 0; index < exponent; index += 1) {
    power *= TEN_N;
  }
  return power;
}

function absBig(value: bigint): bigint {
  return value < ZERO_N ? -value : value;
}

function isOdd(value: bigint): boolean {
  return value % TWO_N !== ZERO_N;
}

/** Rounding strategies of rust_decimal `RoundingStrategy`. */
export type RoundingStrategy =
  | "midpoint_nearest_even"
  | "midpoint_away_from_zero"
  | "midpoint_toward_zero"
  | "to_zero"
  | "away_from_zero"
  | "to_negative_infinity"
  | "to_positive_infinity";

export type DecimalErrorKind = "overflow" | "division_by_zero";

/**
 * Thrown by the unchecked arithmetic methods. The messages are the live
 * QuantFlow evaluator texts.
 */
export class DecimalError extends Error {
  readonly kind: DecimalErrorKind;

  constructor(kind: DecimalErrorKind) {
    super(
      kind === "overflow" ? "numeric result overflowed" : "division by zero"
    );
    this.name = "DecimalError";
    this.kind = kind;
  }
}

const PARSE_ERRORS = {
  empty: "Invalid decimal: empty",
  noDigits: "Invalid decimal: no digits found",
  twoPoints: "Invalid decimal: two decimal points",
  leadingSeparator: "Invalid decimal: must start lead with a number",
  unknownCharacter: "Invalid decimal: unknown character",
  tooManyDigits: "Invalid decimal: overflow from too many digits",
  roundingOverflow: "Invalid decimal: overflow from mantissa after rounding",
  underflow: "Number has a high precision that can not be represented.",
  exceedsMaximum: "Number exceeds maximum value that can be represented.",
  failedToParse: "Failed to parse",
} as const;

function scaleExceedsMessage(scale: number): string {
  return `Scale exceeds the maximum precision allowed: ${scale} > ${MAX_SCALE}`;
}

export class Decimal {
  static readonly MAX_SCALE = MAX_SCALE;
  static readonly ZERO = new Decimal(ZERO_N, 0);
  static readonly ONE = new Decimal(ONE_N, 0);
  static readonly NEGATIVE_ONE = new Decimal(-ONE_N, 0);
  static readonly MAX = new Decimal(MAX_MANTISSA, 0);
  static readonly MIN = new Decimal(-MAX_MANTISSA, 0);

  /** Signed integer mantissa; |mantissa| < 2^96. */
  readonly mantissa: bigint;
  /** Number of fractional digits, 0..=28. */
  readonly scale: number;

  /**
   * Prefer the factory methods. The constructor enforces the invariants and
   * throws `RangeError` on an out-of-range mantissa or scale.
   */
  constructor(mantissa: bigint, scale: number) {
    if (!Number.isInteger(scale) || scale < 0 || scale > MAX_SCALE) {
      throw new RangeError(`Decimal scale must be 0..=${MAX_SCALE}: ${scale}`);
    }
    if (absBig(mantissa) > MAX_MANTISSA) {
      throw new RangeError("Decimal mantissa exceeds 96 bits");
    }
    this.mantissa = mantissa;
    this.scale = scale;
  }

  /** `mantissa / 10^scale`, or null when out of range. */
  static fromParts(mantissa: bigint, scale: number): Decimal | null {
    if (!Number.isInteger(scale) || scale < 0 || scale > MAX_SCALE) {
      return null;
    }
    if (absBig(mantissa) > MAX_MANTISSA) {
      return null;
    }
    return new Decimal(mantissa, scale);
  }

  /** An integer (rust_decimal `try_from_i128_with_scale(value, 0)`). */
  static fromBigInt(value: bigint): Decimal | null {
    return Decimal.fromParts(value, 0);
  }

  /**
   * QuantFlow `ApiNumber::to_decimal`: a whole number within ±(2^53 - 1) is
   * exact; anything else goes through `fromF64Retain`. Null for non-finite
   * input or a magnitude beyond the decimal range.
   */
  static fromNumber(value: number): Decimal | null {
    if (!Number.isFinite(value)) {
      return null;
    }
    if (Number.isInteger(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER) {
      return new Decimal(BigInt(value), 0);
    }
    return Decimal.fromF64Retain(value);
  }

  /**
   * rust_decimal `from_f64_retain`: the binary value converted with every
   * retained bit (`0.1` becomes `0.1000000000000000055511151231`).
   */
  static fromF64Retain(value: number): Decimal | null {
    if (!Number.isFinite(value)) {
      return null;
    }
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);
    const high = view.getUint32(0);
    const low = view.getUint32(4);
    const positive = high >>> 31 === 0;
    const biasedExponent = (high >>> 20) & 0x7ff;
    const fraction = BigInt(high & 0xfffff) * UINT32_N + BigInt(low);
    if (biasedExponent === 0 && fraction === ZERO_N) {
      return Decimal.ZERO;
    }

    let exponent2 = biasedExponent - 1023;
    let bits = fraction;
    if (biasedExponent === 0) {
      exponent2 += 1;
    } else {
      bits += F64_HIDDEN_BIT;
    }
    exponent2 -= 52;

    let exponent5 = -exponent2;
    let exponent10 = exponent2;
    while (exponent5 > 0) {
      if (!isOdd(bits)) {
        exponent10 += 1;
        exponent5 -= 1;
        bits /= TWO_N;
      } else {
        exponent5 -= 1;
        const times5 = bits * FIVE_N;
        if (times5 < MANTISSA_LIMIT) {
          bits = times5;
        } else {
          exponent10 += 1;
          bits /= TWO_N;
        }
      }
    }
    while (exponent5 < 0) {
      if (bits < MANTISSA_TOP_BIT) {
        exponent10 -= 1;
        exponent5 += 1;
        bits *= TWO_N;
      } else if (exponent10 * 2 > -exponent5) {
        return null;
      } else {
        exponent5 += 1;
        bits /= FIVE_N;
      }
    }
    while (exponent10 > 0) {
      const times10 = bits * TEN_N;
      if (times10 >= MANTISSA_LIMIT) {
        return null;
      }
      bits = times10;
      exponent10 -= 1;
    }
    while (exponent10 < -MAX_SCALE) {
      const remainder = bits % TEN_N;
      bits /= TEN_N;
      exponent10 += 1;
      if (bits === ZERO_N) {
        exponent10 = 0;
      } else if (remainder >= FIVE_N) {
        bits += ONE_N;
      }
    }
    return new Decimal(positive ? bits : -bits, -exponent10);
  }

  /**
   * rust_decimal `from_str` (`str::parse`): digits with an optional sign, one
   * decimal point and `_` separators. Fractional digits beyond what fits are
   * rounded (half up on the first dropped digit).
   */
  static parse(text: string): ValueResult<Decimal> {
    return parseRadix10(text, true);
  }

  /**
   * rust_decimal `from_str_exact`: like `parse`, but more fractional digits
   * than fit is an error instead of a rounding.
   */
  static parseExact(text: string): ValueResult<Decimal> {
    return parseRadix10(text, false);
  }

  /** rust_decimal `from_scientific` (`1.2e10`, `9.7E-7`). */
  static parseScientific(text: string): ValueResult<Decimal> {
    const exponentAt = firstExponentMarker(text);
    if (exponentAt === -1) {
      return fail(PARSE_ERRORS.failedToParse);
    }
    const base = Decimal.parse(text.slice(0, exponentAt));
    if (!base.ok) {
      return base;
    }
    const exponentText = text.slice(exponentAt + 1);
    const current = base.value;
    if (exponentText.startsWith("-")) {
      const exponent = parseU32(exponentText.slice(1));
      if (exponent === null) {
        return fail(PARSE_ERRORS.failedToParse);
      }
      if (exponent > MAX_SCALE) {
        return fail(scaleExceedsMessage(exponent));
      }
      const scale = current.scale + exponent;
      if (scale > MAX_SCALE) {
        return fail(scaleExceedsMessage(scale));
      }
      return ok(new Decimal(current.mantissa, scale));
    }
    const exponent = parseU32(exponentText);
    if (exponent === null) {
      return fail(PARSE_ERRORS.failedToParse);
    }
    if (exponent <= current.scale) {
      return ok(new Decimal(current.mantissa, current.scale - exponent));
    }
    if (exponent > MAX_SCALE) {
      return fail(scaleExceedsMessage(exponent));
    }
    let result = current;
    let remaining = exponent;
    while (remaining > 0) {
      const step = remaining >= 19 ? 19 : remaining;
      remaining -= step;
      const product = result.checkedMul(new Decimal(pow10(step), 0));
      if (product === null) {
        return fail(PARSE_ERRORS.exceedsMaximum);
      }
      result = product;
    }
    return ok(result.normalize());
  }

  static min(left: Decimal, right: Decimal): Decimal {
    return left.cmp(right) > 0 ? right : left;
  }

  static max(left: Decimal, right: Decimal): Decimal {
    return left.cmp(right) < 0 ? right : left;
  }

  isZero(): boolean {
    return this.mantissa === ZERO_N;
  }

  /** True for a value below zero. */
  isNegative(): boolean {
    return this.mantissa < ZERO_N;
  }

  /** True for a value above zero. */
  isPositive(): boolean {
    return this.mantissa > ZERO_N;
  }

  /** True when there is no fractional part (`2.00` is an integer). */
  isInteger(): boolean {
    return this.scale === 0 || this.mantissa % pow10(this.scale) === ZERO_N;
  }

  /** Numeric three-way comparison; the scale does not matter. */
  cmp(other: Decimal): Ordering {
    const scale = Math.max(this.scale, other.scale);
    const left = this.mantissa * pow10(scale - this.scale);
    const right = other.mantissa * pow10(scale - other.scale);
    return left < right ? -1 : left > right ? 1 : 0;
  }

  /** Numeric equality (`1.5` equals `1.50`). */
  equals(other: Decimal): boolean {
    return this.cmp(other) === 0;
  }

  /** rust_decimal `Ord::clamp`; throws when `minimum > maximum`. */
  clamp(minimum: Decimal, maximum: Decimal): Decimal {
    if (minimum.cmp(maximum) > 0) {
      throw new RangeError("Decimal clamp minimum is greater than maximum");
    }
    if (this.cmp(minimum) < 0) {
      return minimum;
    }
    if (this.cmp(maximum) > 0) {
      return maximum;
    }
    return this;
  }

  neg(): Decimal {
    return new Decimal(-this.mantissa, this.scale);
  }

  abs(): Decimal {
    return this.mantissa < ZERO_N ? this.neg() : this;
  }

  /** rust_decimal `checked_add`: null on overflow. */
  checkedAdd(other: Decimal): Decimal | null {
    return addSub(this, other, false);
  }

  /** rust_decimal `checked_sub`: null on overflow. */
  checkedSub(other: Decimal): Decimal | null {
    return addSub(this, other, true);
  }

  /** rust_decimal `checked_mul`: null on overflow. */
  checkedMul(other: Decimal): Decimal | null {
    return multiply(this, other);
  }

  /** rust_decimal `checked_div`: null on overflow or a zero divisor. */
  checkedDiv(other: Decimal): Decimal | null {
    if (other.isZero()) {
      return null;
    }
    return divide(this, other);
  }

  /** rust_decimal `checked_rem`: null for a zero divisor. */
  checkedRem(other: Decimal): Decimal | null {
    if (other.isZero()) {
      return null;
    }
    return remainder(this, other);
  }

  /** Addition; throws `DecimalError("overflow")`. */
  add(other: Decimal): Decimal {
    return orOverflow(this.checkedAdd(other));
  }

  /** Subtraction; throws `DecimalError("overflow")`. */
  sub(other: Decimal): Decimal {
    return orOverflow(this.checkedSub(other));
  }

  /** Multiplication; throws `DecimalError("overflow")`. */
  mul(other: Decimal): Decimal {
    return orOverflow(this.checkedMul(other));
  }

  /** Division; throws `DecimalError("division_by_zero" | "overflow")`. */
  div(other: Decimal): Decimal {
    if (other.isZero()) {
      throw new DecimalError("division_by_zero");
    }
    return orOverflow(divide(this, other));
  }

  /** Remainder (sign of the dividend); throws for a zero divisor. */
  rem(other: Decimal): Decimal {
    if (other.isZero()) {
      throw new DecimalError("division_by_zero");
    }
    return remainder(this, other);
  }

  /** Drops the fractional part; the result has scale 0. */
  trunc(): Decimal {
    if (this.scale === 0) {
      return this;
    }
    return new Decimal(this.mantissa / pow10(this.scale), 0);
  }

  /** `self - self.trunc()`, with rust_decimal's subtraction rules. */
  fract(): Decimal {
    return this.sub(this.trunc());
  }

  /** Largest integer <= self (scale 0). */
  floor(): Decimal {
    if (this.scale === 0) {
      return this;
    }
    const truncated = this.trunc();
    const hadFraction = this.mantissa % pow10(this.scale) !== ZERO_N;
    return this.isNegative() && hadFraction
      ? truncated.sub(Decimal.ONE)
      : truncated;
  }

  /** Smallest integer >= self (scale 0). */
  ceil(): Decimal {
    if (this.scale === 0) {
      return this;
    }
    const truncated = this.trunc();
    const hadFraction = this.mantissa % pow10(this.scale) !== ZERO_N;
    return this.isPositive() && hadFraction
      ? truncated.add(Decimal.ONE)
      : truncated;
  }

  /** rust_decimal `round`: banker's rounding to an integer. */
  round(): Decimal {
    return this.roundDp(0);
  }

  /** Rounds half away from zero to `dp` fractional digits. */
  roundHalfAwayFromZero(dp = 0): Decimal {
    return this.roundDp(dp, "midpoint_away_from_zero");
  }

  /**
   * rust_decimal `round_dp_with_strategy`. A value that already has at most
   * `dp` fractional digits is returned unchanged; otherwise the result has
   * exactly `dp` fractional digits.
   */
  roundDp(
    dp: number,
    strategy: RoundingStrategy = "midpoint_nearest_even"
  ): Decimal {
    if (!Number.isInteger(dp) || dp < 0) {
      throw new RangeError(
        `Decimal rounding places must be a non-negative integer: ${dp}`
      );
    }
    if (this.scale <= dp) {
      return this;
    }
    if (this.isZero()) {
      return new Decimal(ZERO_N, dp);
    }
    const negative = this.isNegative();
    const magnitude = absBig(this.mantissa);
    const divisor = pow10(this.scale - dp);
    let kept = magnitude / divisor;
    const dropped = magnitude % divisor;
    const half = divisor / TWO_N;
    if (roundsUp(strategy, dropped, half, kept, negative)) {
      kept += ONE_N;
    }
    return new Decimal(negative ? -kept : kept, dp);
  }

  /** Strips trailing fractional zeros (`3.100` becomes `3.1`). */
  normalize(): Decimal {
    if (this.isZero()) {
      return this.scale === 0 ? this : Decimal.ZERO;
    }
    let mantissa = this.mantissa;
    let scale = this.scale;
    while (scale > 0 && mantissa % TEN_N === ZERO_N) {
      mantissa /= TEN_N;
      scale -= 1;
    }
    return scale === this.scale ? this : new Decimal(mantissa, scale);
  }

  /** Integer part as a BigInt (rust_decimal `as_i128`). */
  truncToBigInt(): bigint {
    return this.mantissa / pow10(this.scale);
  }

  /**
   * rust_decimal 1.43 `as_f64` / `to_f64`: scale 0 converts the integer;
   * otherwise `integral + frac / 10^scale`, then rounded to `scale` decimal
   * places in f64 with `powi`.
   */
  toNumber(): number {
    if (this.scale === 0) {
      return Number(this.mantissa);
    }
    const negative = this.isNegative();
    const magnitude = absBig(this.mantissa);
    const precision = pow10(this.scale);
    const integral = Number(magnitude / precision);
    const fraction = Number(magnitude % precision) / Number(precision);
    if (fraction === 0) {
      return negative ? -integral : integral;
    }
    const value = integral + fraction;
    const roundTo = powi(10, this.scale);
    const rounded = roundHalfAwayFromZero(value * roundTo) / roundTo;
    return negative ? -rounded : rounded;
  }

  /** rust_decimal `Display`: plain notation that keeps the scale. */
  toString(): string {
    const sign = this.mantissa < ZERO_N ? "-" : "";
    const digits = absBig(this.mantissa).toString();
    if (this.scale === 0) {
      return `${sign}${digits}`;
    }
    const padded = digits.padStart(this.scale + 1, "0");
    const pointAt = padded.length - this.scale;
    return `${sign}${padded.slice(0, pointAt)}.${padded.slice(pointAt)}`;
  }

  /** JSON form is the display string (scale kept). */
  toJSON(): string {
    return this.toString();
  }
}

function orOverflow(result: Decimal | null): Decimal {
  if (result === null) {
    throw new DecimalError("overflow");
  }
  return result;
}

function roundsUp(
  strategy: RoundingStrategy,
  dropped: bigint,
  half: bigint,
  kept: bigint,
  negative: boolean
): boolean {
  switch (strategy) {
    case "midpoint_nearest_even":
      return dropped > half || (dropped === half && isOdd(kept));
    case "midpoint_away_from_zero":
      return dropped >= half;
    case "midpoint_toward_zero":
      return dropped > half;
    case "to_zero":
      return false;
    case "away_from_zero":
      return dropped !== ZERO_N;
    case "to_negative_infinity":
      return negative && dropped !== ZERO_N;
    case "to_positive_infinity":
      return !negative && dropped !== ZERO_N;
    default:
      return assertNever(strategy);
  }
}

/**
 * Fits an exact signed result into 96 bits and scale <= 28 by dropping the
 * fewest fractional digits, rounding half-to-even on the exact remainder
 * (rust_decimal `Buf24::rescale`). Null when the integer part alone does not
 * fit.
 */
function fitExact(value: bigint, scale: number): Decimal | null {
  const negative = value < ZERO_N;
  const magnitude = absBig(value);
  if (magnitude < MANTISSA_LIMIT && scale <= MAX_SCALE) {
    return new Decimal(value, scale);
  }
  let drop = Math.max(0, scale - MAX_SCALE);
  while (magnitude / pow10(drop) >= MANTISSA_LIMIT) {
    drop += 1;
  }
  if (drop > scale) {
    return null;
  }
  const divisor = pow10(drop);
  let kept = magnitude / divisor;
  const dropped = magnitude % divisor;
  const half = divisor / TWO_N;
  let newScale = scale - drop;
  if (dropped > half || (dropped === half && isOdd(kept))) {
    kept += ONE_N;
  }
  if (kept >= MANTISSA_LIMIT) {
    // The rounding carried past 96 bits: drop one more digit.
    if (newScale === 0) {
      return null;
    }
    const lastDigit = kept % TEN_N;
    kept /= TEN_N;
    newScale -= 1;
    if (lastDigit > FIVE_N || (lastDigit === FIVE_N && isOdd(kept))) {
      kept += ONE_N;
    }
  }
  return new Decimal(negative ? -kept : kept, newScale);
}

function addSub(
  left: Decimal,
  right: Decimal,
  subtract: boolean
): Decimal | null {
  if (left.isZero()) {
    return subtract ? right.neg() : right;
  }
  if (right.isZero()) {
    return left;
  }
  const scale = Math.max(left.scale, right.scale);
  const leftAligned = left.mantissa * pow10(scale - left.scale);
  const rightAligned = right.mantissa * pow10(scale - right.scale);
  return fitExact(
    subtract ? leftAligned - rightAligned : leftAligned + rightAligned,
    scale
  );
}

function multiply(left: Decimal, right: Decimal): Decimal | null {
  if (left.isZero() || right.isZero()) {
    return Decimal.ZERO;
  }
  const scale = left.scale + right.scale;
  // rust_decimal's 32-bit x 32-bit fast path returns a scale-0 zero when the
  // combined scale is too large to keep any digit.
  if (
    absBig(left.mantissa) < UINT32_N &&
    absBig(right.mantissa) < UINT32_N &&
    scale > MAX_SCALE + 19
  ) {
    return Decimal.ZERO;
  }
  return fitExact(left.mantissa * right.mantissa, scale);
}

/**
 * rust_decimal `find_scale`: the largest power x (0..=9, and scale + x <= 28)
 * for which quotient * 10^x still fits 96 bits; null when even that leaves the
 * scale negative.
 */
function findScale(quotient: bigint, scale: number): number | null {
  const cap = scale > MAX_SCALE - 9 ? MAX_SCALE - scale : 9;
  let power = cap;
  while (power > 0 && quotient * pow10(power) > MAX_MANTISSA) {
    power -= 1;
  }
  if (power === 9) {
    return 9;
  }
  if (power + scale < 0) {
    return null;
  }
  return power;
}

/**
 * rust_decimal `div_impl`. The quotient is extended digit group by digit
 * group (up to 9 digits at a time) until the remainder is zero, the scale
 * reaches 28, or another digit would not fit 96 bits; the last step rounds
 * half-to-even.
 */
function divide(dividend: Decimal, divisor: Decimal): Decimal | null {
  if (dividend.isZero()) {
    return Decimal.ZERO;
  }
  const negative = dividend.isNegative() !== divisor.isNegative();
  const divisorMagnitude = absBig(divisor.mantissa);
  const dividendMagnitude = absBig(dividend.mantissa);
  let scale = dividend.scale - divisor.scale;
  let quotient = dividendMagnitude / divisorMagnitude;
  let rest = dividendMagnitude % divisorMagnitude;
  let requireUnscale = false;

  if (rest !== ZERO_N || scale < 0) {
    for (;;) {
      let power: number;
      if (rest === ZERO_N) {
        if (scale >= 0) {
          break;
        }
        power = Math.min(9, -scale);
      } else {
        requireUnscale = true;
        let exhausted = scale === MAX_SCALE;
        if (!exhausted) {
          const found = findScale(quotient, scale);
          if (found === null) {
            return null;
          }
          power = found;
          exhausted = found === 0;
        } else {
          power = 0;
        }
        if (exhausted) {
          const doubled = rest * TWO_N;
          if (
            doubled > divisorMagnitude ||
            (doubled === divisorMagnitude && isOdd(quotient))
          ) {
            quotient += ONE_N;
            if (quotient >= MANTISSA_LIMIT) {
              const reduced = unscaleFromOverflow(quotient, scale, true);
              if (reduced === null) {
                return null;
              }
              quotient = reduced.quotient;
              scale = reduced.scale;
            }
          }
          break;
        }
      }

      scale += power;
      const factor = pow10(power);
      quotient *= factor;
      if (quotient >= MANTISSA_LIMIT) {
        return null;
      }
      const scaledRest = rest * factor;
      quotient += scaledRest / divisorMagnitude;
      rest = scaledRest % divisorMagnitude;
      if (quotient >= MANTISSA_LIMIT) {
        const reduced = unscaleFromOverflow(quotient, scale, rest !== ZERO_N);
        if (reduced === null) {
          return null;
        }
        quotient = reduced.quotient;
        scale = reduced.scale;
        break;
      }
    }
  }

  if (requireUnscale) {
    const trimmed = unscale(quotient, scale);
    quotient = trimmed.quotient;
    scale = trimmed.scale;
  }
  return new Decimal(negative ? -quotient : quotient, scale);
}

/** rust_decimal `unscale_from_overflow`: one digit less, half-to-even. */
function unscaleFromOverflow(
  quotient: bigint,
  scale: number,
  sticky: boolean
): { quotient: bigint; scale: number } | null {
  const reducedScale = scale - 1;
  if (reducedScale < 0) {
    return null;
  }
  let reduced = quotient / TEN_N;
  const lastDigit = quotient % TEN_N;
  if (
    lastDigit > FIVE_N ||
    (lastDigit === FIVE_N && (sticky || isOdd(reduced)))
  ) {
    reduced += ONE_N;
  }
  return { quotient: reduced, scale: reducedScale };
}

/**
 * rust_decimal 1.43 `unscale`, applied after an inexact division step: it
 * removes 10^8 groups only while the low 32 bits are all zero, then at most
 * one 10^4, one 10^2 and one 10^1 step. So `1 / 2` displays as `0.50` and
 * `1 / 8` as `0.125`, exactly as rust_decimal prints them.
 */
function unscale(
  quotient: bigint,
  scale: number
): { quotient: bigint; scale: number } {
  let value = quotient;
  let current = scale;
  const hundredMillion = pow10(8);
  while (
    (value & LOW_32_BITS_N) === ZERO_N &&
    current >= 8 &&
    value % hundredMillion === ZERO_N
  ) {
    value /= hundredMillion;
    current -= 8;
  }
  const steps: ReadonlyArray<readonly [bigint, number]> = [
    [BigInt(0xf), 4],
    [BigInt(0x3), 2],
    [BigInt(0x1), 1],
  ];
  for (const [mask, digits] of steps) {
    const divisor = pow10(digits);
    if (
      (value & mask) === ZERO_N &&
      current >= digits &&
      value % divisor === ZERO_N
    ) {
      value /= divisor;
      current -= digits;
    }
  }
  return { quotient: value, scale: current };
}

/**
 * rust_decimal `rem_impl`: equal magnitudes give a scale-0 zero, a smaller
 * dividend is returned unchanged, otherwise the exact remainder at the larger
 * scale with the dividend's sign.
 */
function remainder(dividend: Decimal, divisor: Decimal): Decimal {
  if (dividend.isZero()) {
    return Decimal.ZERO;
  }
  const scale = Math.max(dividend.scale, divisor.scale);
  const left = absBig(dividend.mantissa) * pow10(scale - dividend.scale);
  const right = absBig(divisor.mantissa) * pow10(scale - divisor.scale);
  if (left === right) {
    return Decimal.ZERO;
  }
  if (left < right) {
    return dividend;
  }
  const magnitude = left % right;
  return new Decimal(dividend.isNegative() ? -magnitude : magnitude, scale);
}

function firstExponentMarker(text: string): number {
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (char === "e" || char === "E") {
      return index;
    }
  }
  return -1;
}

/** Rust `u32::from_str`: optional `+`, then ASCII digits, at most u32::MAX. */
function parseU32(text: string): number | null {
  if (!/^\+?[0-9]+$/.test(text)) {
    return null;
  }
  const value = Number(text.startsWith("+") ? text.slice(1) : text);
  return value <= 0xffffffff ? value : null;
}

/** UTF-8 bytes of a string (rust_decimal parses bytes). */
function utf8Bytes(text: string): number[] {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return bytes;
}

const CHAR_0 = 0x30;
const CHAR_9 = 0x39;
const CHAR_POINT = 0x2e;
const CHAR_MINUS = 0x2d;
const CHAR_PLUS = 0x2b;
const CHAR_UNDERSCORE = 0x5f;

function isDigit(byte: number): boolean {
  return byte >= CHAR_0 && byte <= CHAR_9;
}

function invalidByte(byte: number): ValueResult<Decimal> {
  if (byte === CHAR_POINT) {
    return fail(PARSE_ERRORS.twoPoints);
  }
  if (byte === CHAR_UNDERSCORE) {
    return fail(PARSE_ERRORS.leadingSeparator);
  }
  return fail(PARSE_ERRORS.unknownCharacter);
}

function finishParse(
  hasDigits: boolean,
  negative: boolean,
  data: bigint,
  scale: number
): ValueResult<Decimal> {
  if (!hasDigits) {
    return fail(PARSE_ERRORS.noDigits);
  }
  return ok(new Decimal(negative ? -data : data, scale));
}

/**
 * rust_decimal `maybe_round`: rounds on the first dropped digit, then checks
 * that the remaining bytes are digits, separators or a single point.
 */
function maybeRound(
  data: bigint,
  bytes: readonly number[],
  at: number,
  scale: number,
  point: boolean,
  negative: boolean
): ValueResult<Decimal> {
  const nextByte = bytes[at] ?? 0;
  let digit: number;
  if (isDigit(nextByte)) {
    digit = nextByte - CHAR_0;
  } else if (
    nextByte === CHAR_UNDERSCORE ||
    (nextByte === CHAR_POINT && !point)
  ) {
    digit = 0;
  } else {
    return invalidByte(nextByte);
  }
  let rounded = data;
  let roundedScale = scale;
  if (digit >= 5) {
    rounded += ONE_N;
    if (rounded >= MANTISSA_LIMIT) {
      if (roundedScale === 0) {
        return fail(PARSE_ERRORS.roundingOverflow);
      }
      rounded = (rounded + BigInt(4)) / TEN_N;
      roundedScale -= 1;
    }
  }
  let seenPoint = point || nextByte === CHAR_POINT;
  for (let index = at + 1; index < bytes.length; index += 1) {
    const byte = bytes[index] ?? 0;
    if (isDigit(byte) || byte === CHAR_UNDERSCORE) {
      continue;
    }
    if (byte === CHAR_POINT && !seenPoint) {
      seenPoint = true;
      continue;
    }
    return invalidByte(byte);
  }
  return finishParse(true, negative, rounded, roundedScale);
}

/**
 * rust_decimal `parse_str_radix_10` (round = true) and
 * `parse_str_radix_10_exact` (round = false), including the switch from the
 * 64-bit to the 96-bit accumulator and its rounding rules.
 */
function parseRadix10(text: string, round: boolean): ValueResult<Decimal> {
  const bytes = utf8Bytes(text);
  if (bytes.length === 0) {
    return fail(PARSE_ERRORS.empty);
  }
  const big = bytes.length >= BYTES_TO_OVERFLOW_U64;
  let point = false;
  let negative = false;
  let hasDigits = false;
  let wide = false;
  let data = ZERO_N;
  let scale = 0;

  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index] ?? 0;
    const isLast = index + 1 >= bytes.length;

    if (!wide) {
      if (isDigit(byte)) {
        data = data * TEN_N + BigInt(byte - CHAR_0);
        if (point) {
          scale += 1;
        }
        hasDigits = true;
        if (isLast) {
          return finishParse(true, negative, data, scale);
        }
        if (point && big && scale >= MAX_SCALE) {
          return round
            ? maybeRound(data, bytes, index + 1, scale, point, negative)
            : fail(PARSE_ERRORS.underflow);
        }
        if (big && data >= WILL_OVERFLOW_U64) {
          wide = true;
        }
        continue;
      }
      if (byte === CHAR_POINT && !point) {
        point = true;
        continue;
      }
      if ((byte === CHAR_MINUS || byte === CHAR_PLUS) && index === 0) {
        negative = byte === CHAR_MINUS;
        continue;
      }
      if (byte === CHAR_UNDERSCORE && hasDigits) {
        continue;
      }
      return invalidByte(byte);
    }

    if (isDigit(byte)) {
      const next = data * TEN_N + BigInt(byte - CHAR_0);
      if (next >= MANTISSA_LIMIT) {
        if (!point) {
          return fail(PARSE_ERRORS.tooManyDigits);
        }
        return round
          ? maybeRound(data, bytes, index, scale, point, negative)
          : fail(PARSE_ERRORS.underflow);
      }
      data = next;
      if (point) {
        scale += 1;
      }
      if (isLast) {
        return finishParse(true, negative, data, scale);
      }
      if (point && scale >= MAX_SCALE) {
        if (!round) {
          return fail(PARSE_ERRORS.underflow);
        }
        let roundAt = index + 1;
        if (bytes[roundAt] === CHAR_UNDERSCORE) {
          while (roundAt < bytes.length && bytes[roundAt] === CHAR_UNDERSCORE) {
            roundAt += 1;
          }
          if (roundAt >= bytes.length) {
            return finishParse(true, negative, data, scale);
          }
        }
        return maybeRound(data, bytes, roundAt, scale, point, negative);
      }
      continue;
    }
    if (byte === CHAR_POINT && !point) {
      point = true;
      continue;
    }
    if (byte === CHAR_UNDERSCORE) {
      continue;
    }
    return invalidByte(byte);
  }

  return finishParse(hasDigits, negative, data, scale);
}
