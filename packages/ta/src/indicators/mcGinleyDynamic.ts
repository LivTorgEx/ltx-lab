/**
 * McGinley dynamic: starts at the first value (the EMA seed), then
 * md + (x − md) / (length × (x / md)^4).
 */
export class McGinleyDynamic {
  private readonly length: number;
  private current: number | undefined;

  constructor(length: number) {
    this.length = length;
  }

  next(value: number): number | undefined {
    this.current =
      this.current === undefined
        ? value
        : this.current +
          (value - this.current) /
            (this.length * Math.pow(value / this.current, 4));
    return this.current;
  }
}
