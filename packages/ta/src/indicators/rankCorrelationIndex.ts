import { RollingWindow, pearsonCorrelation } from "./rollingWindow";

/** Ascending ranks (0-based); equal values share the average of their positions. */
function averageRanks(values: readonly number[]): number[] {
  const order = values
    .map((value, index) => ({ value, index }))
    .sort((a, b) => a.value - b.value);
  const ranks: number[] = new Array<number>(values.length).fill(0);
  let start = 0;
  while (start < order.length) {
    let end = start;
    while (
      end + 1 < order.length &&
      order[end + 1]?.value === order[start]?.value
    ) {
      end += 1;
    }
    const rank = (start + end) / 2;
    for (let position = start; position <= end; position += 1) {
      const entry = order[position];
      if (entry !== undefined) {
        ranks[entry.index] = rank;
      }
    }
    start = end + 1;
  }
  return ranks;
}

/**
 * Rank correlation index: 100 × the correlation of the ascending price ranks
 * (ties share their average rank) with the bar order over `length` bars. A
 * flat window gives `undefined`.
 */
export class RankCorrelationIndex {
  private readonly window: RollingWindow;
  private readonly times: number[];

  constructor(length: number) {
    this.window = new RollingWindow(length);
    this.times = Array.from(
      { length: this.window.length },
      (_, index) => index
    );
  }

  next(value: number): number | undefined {
    this.window.push(value);
    if (!this.window.full) {
      return undefined;
    }
    const oldestFirst = [...this.window.toArray()].reverse();
    const correlation = pearsonCorrelation(
      averageRanks(oldestFirst),
      this.times
    );
    return correlation === undefined ? undefined : 100 * correlation;
  }
}
