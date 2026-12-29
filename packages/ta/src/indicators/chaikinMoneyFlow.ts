import type { VolumeBar } from "../candle";
import { moneyFlowVolume } from "./accumulationDistribution";
import { WindowSum } from "./rollingWindow";

/** Chaikin money flow: Σ money flow volume / Σ volume over `length` bars. */
export class ChaikinMoneyFlow {
  private readonly flows: WindowSum;
  private readonly volumes: WindowSum;

  constructor(length: number) {
    this.flows = new WindowSum(length);
    this.volumes = new WindowSum(length);
  }

  next(bar: VolumeBar): number | undefined {
    const flows = this.flows.next(moneyFlowVolume(bar));
    const volumes = this.volumes.next(bar.volume ?? 0);
    return flows === undefined || volumes === undefined || volumes === 0
      ? undefined
      : flows / volumes;
  }
}
