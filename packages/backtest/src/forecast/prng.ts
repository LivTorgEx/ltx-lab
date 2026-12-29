/**
 * Deterministic random numbers of the forecast generator: `mulberry32` and
 * `irwinHallNormal` from `@ltx-lab/ta`, so the backtest and the chart share
 * one implementation. This module keeps the backtest's import path and API.
 */
export { irwinHallNormal, mulberry32 } from "@ltx-lab/ta";
export type { UniformSource } from "@ltx-lab/ta";
