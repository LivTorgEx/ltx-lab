import { PositionOrder } from "../client/order";

export type BacktestRunPositionSchema = {
  id: number;
  orders: PositionOrder[];
  side: string;
  total_profit: number;
  fee: number;
  /**
   * Open time (ms) of the bar of the closing fill; `null` while the position is open (a
   * browser run, also in a bar replay frame). Server runs omit it: a position whose listed
   * fills are flat is closed.
   */
  closed_bar_time?: number | null;
  /**
   * Server runs: the position's opening notional. The server saves it with the position's
   * final figures when the position closes, so it is `null` while the position is open and
   * set once it closed, also when its fill list was cut at 1,000 fills.
   */
  open_notional?: number | null;
  /**
   * A browser run seeded with a running bot's state: the bot's position the run started
   * with (its size, entry price and open time). Its fills cover the run only. `null` for a
   * position the run opened; server runs omit it.
   */
  seed?: BacktestRunPositionSeed | null;
};

/** The bot's position a seeded browser run started with. */
export type BacktestRunPositionSeed = {
  /** Milliseconds the bot's position opened. */
  opened_at: number;
  /** Base quantity. */
  qty: number;
  entry_price: number;
};
