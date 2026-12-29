import type { HighBar, LowBar } from "../candle";
import { ZigZagPivots, type ZigZagPivotPoint } from "./zigZagPivots";

/** The pitchfork types of TradingView's Auto pitchfork, in its input order. */
export const PITCHFORK_TYPES = [
  "original",
  "schiff",
  "modifiedSchiff",
  "inside",
] as const;

export type PitchforkType = (typeof PITCHFORK_TYPES)[number];

/** Auto pitchfork levels and their default visibility, in drawing order. */
export const AUTO_PITCHFORK_LEVELS: readonly {
  value: number;
  shown: boolean;
}[] = [
  { value: 0.25, shown: false },
  { value: 0.382, shown: false },
  { value: 0.5, shown: true },
  { value: 0.618, shown: false },
  { value: 0.75, shown: false },
  { value: 1, shown: true },
  { value: 1.5, shown: false },
  { value: 1.75, shown: false },
  { value: 2, shown: false },
];

/** The three swings a pitchfork is drawn from, oldest first. */
export type PitchforkPoints = {
  first: ZigZagPivotPoint;
  second: ZigZagPivotPoint;
  third: ZigZagPivotPoint;
};

/** A line through two points (bar index, price), drawn as a ray from `start`. */
export type PitchforkLine = { start: ZigZagPivotPoint; end: ZigZagPivotPoint };

/**
 * Auto pitchfork: the three newest confirmed swings of TradingView's ZigZag
 * library with no deviation threshold (swings over `⌊depth / 2⌋` bars). The
 * newest leg can still move, so the pitchfork uses the leg before it and the
 * start of the leg before that.
 */
export class AutoPitchfork {
  private readonly zigZag: ZigZagPivots;
  private points: Partial<PitchforkPoints> = {};

  constructor(depth: number) {
    this.zigZag = new ZigZagPivots(depth, 0);
  }

  /** Reads one bar and returns the swings, once three are known. */
  next(bar: HighBar & LowBar): PitchforkPoints | undefined {
    if (this.zigZag.next(bar)) {
      const pivots = this.zigZag.pivots;
      const leg = pivots[pivots.length - 2];
      if (leg !== undefined) {
        this.points = {
          ...this.points,
          third: leg.end,
          second: leg.start,
        };
        const before = pivots[pivots.length - 3];
        if (before !== undefined) {
          this.points = { ...this.points, first: before.start };
        }
      }
    }
    const { first, second, third } = this.points;
    return first === undefined || second === undefined || third === undefined
      ? undefined
      : { first, second, third };
  }
}

const average = (a: number, b: number) => (a + b) / 2;

function offsetPrice(start: ZigZagPivotPoint, end: ZigZagPivotPoint): number {
  return (
    ((start.price - end.price) * 0.5) / Math.abs(start.index - end.index - 0.5)
  );
}

/**
 * The median line of a pitchfork of `type`: through its start and end. The
 * end is the middle of the second and third swings on a whole bar; when that
 * middle falls between two bars the end price is corrected by half a bar.
 */
export function pitchforkMedian(
  type: PitchforkType,
  points: PitchforkPoints
): PitchforkLine {
  const { first, second, third } = points;
  const end = {
    index: Math.floor(average(second.index, third.index)),
    price: average(second.price, third.price),
  };
  const needOffset = (third.index - second.index) % 2 !== 0;
  switch (type) {
    case "original": {
      const start = { ...first };
      return {
        start,
        end: {
          ...end,
          price: end.price + (needOffset ? offsetPrice(start, end) : 0),
        },
      };
    }
    case "schiff": {
      const start = {
        index: first.index,
        price: average(second.price, first.price),
      };
      return {
        start,
        end: {
          ...end,
          price: end.price + (needOffset ? offsetPrice(start, end) : 0),
        },
      };
    }
    case "modifiedSchiff": {
      const start = {
        index: Math.floor(average(second.index, first.index)),
        price: average(second.price, first.price),
      };
      const offset = offsetPrice(start, end);
      return {
        start: {
          ...start,
          price:
            start.price + ((first.index - second.index) % 2 !== 0 ? offset : 0),
        },
        end: { ...end, price: end.price + (needOffset ? offset : 0) },
      };
    }
    case "inside": {
      const slope =
        (average(second.price, first.price) - third.price) /
        (average(second.index, first.index) - third.index);
      const start = {
        index: third.index,
        price:
          slope * (third.index - average(second.index, third.index)) +
          end.price,
      };
      return {
        start,
        end: {
          ...end,
          price: end.price - (needOffset ? offsetPrice(start, end) : 0),
        },
      };
    }
  }
}

function levelLine(
  points: PitchforkPoints,
  indexDiff: number,
  priceDiff: number,
  level: number,
  slope: number
): PitchforkLine {
  const { second, third } = points;
  const middleIndex = average(second.index, third.index);
  const middlePrice = average(second.price, third.price);
  const slopeUp = second.price > third.price;
  const at = middleIndex + (slopeUp ? indexDiff : -indexDiff) * level;
  const startIndex = Math.ceil(at);
  const startPrice = middlePrice - priceDiff * level;
  const end = {
    index: startIndex + 1,
    price: slope * (startIndex + 1 - at) + startPrice,
  };
  const fraction = at - startIndex;
  const offset =
    fraction === 0
      ? 0
      : ((startPrice - end.price) * fraction) / (at - end.index);
  return { start: { index: startIndex, price: startPrice - offset }, end };
}

/**
 * The two lines of pitchfork `level` (1 = the handles through the second and
 * third swings), parallel to the median: the one on the second swing's side
 * first.
 */
export function pitchforkLevelLines(
  points: PitchforkPoints,
  median: PitchforkLine,
  level: number
): [PitchforkLine, PitchforkLine] {
  const { second, third } = points;
  const indexDiff = Math.abs(second.index - third.index) / 2;
  const priceDiff = Math.abs(second.price - third.price) / 2;
  const slope =
    (median.end.price - median.start.price) /
    (median.end.index - median.start.index);
  return [
    levelLine(points, -indexDiff, -priceDiff, level, slope),
    levelLine(points, indexDiff, priceDiff, level, slope),
  ];
}
