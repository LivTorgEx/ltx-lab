import {
  MovingAverageOfType,
  type MovingAverageType,
} from "./movingAverageType";

export type MovingAverageRibbonLine = {
  type: MovingAverageType;
  length: number;
};

/** Moving average ribbon: up to four moving averages, each of its own type. */
export class MovingAverageRibbon {
  private readonly averages: MovingAverageOfType[];

  constructor(lines: readonly MovingAverageRibbonLine[]) {
    this.averages = lines.map(
      (line) => new MovingAverageOfType(line.type, line.length)
    );
  }

  /**
   * One value per line, in line order. `sources[i]` is line i's source value
   * (each line has its own "Source" input); `volume` is read by VWMA lines.
   */
  next(sources: readonly number[], volume: number): (number | undefined)[] {
    return this.averages.map((average, index) =>
      average.next(sources[index], volume)
    );
  }
}
