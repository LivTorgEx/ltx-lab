import {
  PriceOscillator,
  type PriceOscillatorMaType,
  type PriceOscillatorOutput,
} from "./priceOscillator";

/**
 * Percentage volume oscillator: the Price oscillator of the volume,
 * 100 × (fast MA − slow MA) / slow MA with its signal and histogram.
 */
export class PercentageVolumeOscillator {
  private readonly oscillator: PriceOscillator;

  constructor(
    fastLength: number,
    slowLength: number,
    signalLength: number,
    oscillatorType: PriceOscillatorMaType,
    signalType: PriceOscillatorMaType
  ) {
    this.oscillator = new PriceOscillator(
      fastLength,
      slowLength,
      signalLength,
      oscillatorType,
      signalType
    );
  }

  next(volume: number): PriceOscillatorOutput {
    return this.oscillator.next(volume);
  }
}
