import { RollingWindow } from "./rollingWindow";

/** Volume-weighted moving average (`ta.vwma`): SMA(x × volume) / SMA(volume). */
export class VolumeWeightedMovingAverage {
  private readonly weighted: RollingWindow;
  private readonly volumes: RollingWindow;

  constructor(length: number) {
    this.weighted = new RollingWindow(length);
    this.volumes = new RollingWindow(length);
  }

  next(value: number, volume: number): number | undefined {
    this.weighted.push(value * volume);
    this.volumes.push(volume);
    const weighted = this.weighted.sum();
    const volumes = this.volumes.sum();
    return weighted === undefined || volumes === undefined
      ? undefined
      : weighted / volumes;
  }
}
