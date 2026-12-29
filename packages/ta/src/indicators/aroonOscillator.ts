import type { HighBar, LowBar } from "../candle";
import { Aroon } from "./aroon";

/** Aroon oscillator: Aroon up − Aroon down. */
export class AroonOscillator {
  private readonly aroon: Aroon;

  constructor(length: number) {
    this.aroon = new Aroon(length);
  }

  next(bar: HighBar & LowBar): number | undefined {
    const { up, down } = this.aroon.next(bar);
    return up === undefined || down === undefined ? undefined : up - down;
  }
}
