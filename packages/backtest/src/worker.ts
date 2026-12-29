/**
 * Worker entry point (`@ltx-lab/backtest/worker`). It only exports the
 * message loop; the app's worker file calls `startBacktestWorker(self)`.
 */
export { startBacktestWorker } from "./worker/start";
export type {
  BacktestWorkerMessage,
  BacktestWorkerOptions,
  BacktestWorkerScope,
} from "./worker/start";
