import type { HighBar, LowBar } from "../candle";
import { DonchianChannels } from "./donchianChannels";

export type IchimokuCloudOutput = {
  conversion: number | undefined;
  base: number | undefined;
  /** Leading span A on the bar it is computed; drawn displacement − 1 bars right. */
  leadingA: number | undefined;
  /** Leading span B on the bar it is computed; drawn displacement − 1 bars right. */
  leadingB: number | undefined;
};

/**
 * Ichimoku cloud: conversion and base lines (Donchian midpoints of their
 * lengths), leading span A = their average and leading span B = the
 * Donchian midpoint of the leading span B length. The lagging span is the
 * close drawn displacement − 1 bars left.
 */
export class IchimokuCloud {
  private readonly conversion: DonchianChannels;
  private readonly base: DonchianChannels;
  private readonly leading: DonchianChannels;

  constructor(
    conversionLength: number,
    baseLength: number,
    leadingSpanBLength: number
  ) {
    this.conversion = new DonchianChannels(conversionLength);
    this.base = new DonchianChannels(baseLength);
    this.leading = new DonchianChannels(leadingSpanBLength);
  }

  next(bar: HighBar & LowBar): IchimokuCloudOutput {
    const conversion = this.conversion.next(bar).basis;
    const base = this.base.next(bar).basis;
    return {
      conversion,
      base,
      leadingA:
        conversion === undefined || base === undefined
          ? undefined
          : (conversion + base) / 2,
      leadingB: this.leading.next(bar).basis,
    };
  }
}
