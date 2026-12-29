import { RollingWindow, SeriesEma } from "./rollingWindow";

/** The averages a Price oscillator "MA type" input offers. */
export const PRICE_OSCILLATOR_MA_TYPES = ["EMA", "SMA"] as const;

export type PriceOscillatorMaType = (typeof PRICE_OSCILLATOR_MA_TYPES)[number];

export type PriceOscillatorOutput = {
  ppo: number | undefined;
  signal: number | undefined;
  histogram: number | undefined;
};

class Average {
  private readonly window: RollingWindow;
  private readonly ema: SeriesEma;
  private readonly type: PriceOscillatorMaType;

  constructor(type: PriceOscillatorMaType, length: number) {
    this.type = type;
    this.window = new RollingWindow(length);
    this.ema = new SeriesEma(length);
  }

  next(value: number | undefined): number | undefined {
    if (value === undefined) {
      return undefined;
    }
    switch (this.type) {
      case "EMA":
        return this.ema.next(value);
      case "SMA":
        this.window.push(value);
        return this.window.mean();
    }
  }
}

/**
 * Price oscillator (PPO): 100 × (fast MA − slow MA) / slow MA, its signal MA
 * and the histogram ppo − signal.
 */
export class PriceOscillator {
  private readonly fast: Average;
  private readonly slow: Average;
  private readonly signal: Average;

  constructor(
    fastLength: number,
    slowLength: number,
    signalLength: number,
    oscillatorType: PriceOscillatorMaType,
    signalType: PriceOscillatorMaType
  ) {
    this.fast = new Average(oscillatorType, fastLength);
    this.slow = new Average(oscillatorType, slowLength);
    this.signal = new Average(signalType, signalLength);
  }

  next(value: number): PriceOscillatorOutput {
    const fast = this.fast.next(value);
    const slow = this.slow.next(value);
    const ppo =
      fast === undefined || slow === undefined || slow === 0
        ? undefined
        : (100 * (fast - slow)) / slow;
    const signal = this.signal.next(ppo);
    return {
      ppo,
      signal,
      histogram:
        ppo === undefined || signal === undefined ? undefined : ppo - signal,
    };
  }
}
