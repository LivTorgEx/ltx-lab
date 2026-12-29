/**
 * The account at every bar close as result columns (`BacktestEquity`,
 * `BacktestOpenPositions`), so bar replay can show the figures of any bar
 * (`replay/projectAt.ts`). One entry per `record`; the runner records once
 * per simulated bar, so entry `i` belongs to bar `i`.
 */
import type {
  BacktestColumn,
  BacktestEquity,
  BacktestOpenPositionSeries,
  BacktestOpenPositions,
} from "../result";
import type { AccountTotals, PnlRange } from "./pnl";
import type { PositionState } from "./positions";

function column(values: readonly number[]): BacktestColumn {
  return Float64Array.from(values);
}

/** The open position of one side, bar by bar; NaN while flat. */
class OpenPositionRecorder {
  private readonly totalProfit: number[] = [];
  private readonly fee: number[] = [];
  private readonly maxProfit: number[] = [];
  private readonly maxLoss: number[] = [];
  private readonly openNotional: number[] = [];
  private readonly maxNotional: number[] = [];
  private readonly minNotional: number[] = [];

  record(position: PositionState | undefined): void {
    if (position === undefined) {
      this.totalProfit.push(Number.NaN);
      this.fee.push(Number.NaN);
      this.maxProfit.push(Number.NaN);
      this.maxLoss.push(Number.NaN);
      this.openNotional.push(Number.NaN);
      this.maxNotional.push(Number.NaN);
      this.minNotional.push(Number.NaN);
      return;
    }
    this.totalProfit.push(position.realizedPnl);
    this.fee.push(position.fee);
    this.maxProfit.push(position.maxProfit);
    this.maxLoss.push(position.maxLoss);
    this.openNotional.push(position.openNotional);
    this.maxNotional.push(position.maxNotional);
    this.minNotional.push(position.minNotional);
  }

  series(): BacktestOpenPositionSeries {
    return {
      total_profit: column(this.totalProfit),
      fee: column(this.fee),
      max_profit: column(this.maxProfit),
      max_loss: column(this.maxLoss),
      open_notional: column(this.openNotional),
      max_notional: column(this.maxNotional),
      min_notional: column(this.minNotional),
    };
  }
}

/** Account totals and open positions at each bar close. */
export class EquityRecorder {
  private readonly pnl: number[] = [];
  private readonly profit: number[] = [];
  private readonly fee: number[] = [];
  private readonly volume: number[] = [];
  private readonly longPnl: number[] = [];
  private readonly shortPnl: number[] = [];
  private readonly minPnl: number[] = [];
  private readonly maxPnl: number[] = [];
  private readonly long = new OpenPositionRecorder();
  private readonly short = new OpenPositionRecorder();

  /**
   * Records one bar close: the totals, the bar's lowest and highest net PnL
   * and the open position of each side.
   */
  record(
    totals: AccountTotals,
    range: PnlRange,
    long: PositionState | undefined,
    short: PositionState | undefined
  ): void {
    this.pnl.push(totals.pnl);
    this.profit.push(totals.profit);
    this.fee.push(totals.fee);
    this.volume.push(totals.volume);
    this.longPnl.push(totals.longPnl);
    this.shortPnl.push(totals.shortPnl);
    this.minPnl.push(range.min);
    this.maxPnl.push(range.max);
    this.long.record(long);
    this.short.record(short);
  }

  equity(): BacktestEquity {
    return {
      pnl: column(this.pnl),
      profit: column(this.profit),
      fee: column(this.fee),
      volume: column(this.volume),
      long_pnl: column(this.longPnl),
      short_pnl: column(this.shortPnl),
      min_pnl: column(this.minPnl),
      max_pnl: column(this.maxPnl),
    };
  }

  openPositions(): BacktestOpenPositions {
    return { long: this.long.series(), short: this.short.series() };
  }
}
