# @ltx-lab/ta

Technical-analysis library in pure TypeScript: indicator classes and the bar
types they read. No runtime dependencies, no DOM, no React, no klinecharts.

Used by `@ltx-lab/chart` (indicator templates), `@ltx-lab/engine` (QuantFlow
`ta.*` bindings) and `@ltx-lab/backtest`.

## Bar types

`Candle` is one closed bar: `timestamp` (open time in ms), `open`, `high`,
`low`, `close`, `volume` and optional `qty_buy` / `qty_sell`. Each indicator
reads only the fields it needs (`CloseBar`, `HighBar`, `LowBar`, `PriceBar`,
`VolumeBar`, `TimedBar`), so klinecharts `KLineData` bars fit as well.

## Indicators

Every indicator is a stateful class: create it with its parameters, then call
`next(...)` once per closed bar in time order.

```ts
import { ExponentialMovingAverage, RelativeStrengthIndex } from "@ltx-lab/ta";
import type { Candle } from "@ltx-lab/ta";

const ema = new ExponentialMovingAverage(20);
const rsi = new RelativeStrengthIndex(14);

function onBar(bar: Candle) {
  const average = ema.next(bar.close);
  const strength = rsi.next(bar);
  return { average, strength };
}
```

| Class                                                                                        | `next` reads                     |
| -------------------------------------------------------------------------------------------- | -------------------------------- |
| `Accumulator`, `ExponentialMovingAverage`, `RelativeMovingAverage`, `SimpleMovingAverage`    | a number                         |
| `BollingerBands`, `LinearRegression`, `Stack`, `Supersmoother`                               | a number                         |
| `AverageTrueRange`, `NormalizedAverageTrueRange`, `TrueRange`                                | a number or `PriceBar`           |
| `LeastSquaresMovingAverage`                                                                  | a number or `CloseBar`           |
| `Maximum` / `Minimum`                                                                        | a number or `HighBar` / `LowBar` |
| `EmaCross`, `RelativeStrengthIndex`                                                          | `CloseBar`                       |
| `ChandelierExit`, `CommodityChannelIndex`, `MeanReversionChannel`, `ParabolicStopAndReverse` | `PriceBar`                       |
| `Stochastic`, `StochasticMomentumIndex`, `SuperTrend`, `ZigZag`                              | `PriceBar`                       |
| `MoneyFlowIndex`                                                                             | `VolumeBar`                      |
| `DirectionalPivotSignal`, `ImbalanceIndicator`                                               | `TimedBar`                       |

## Development

```bash
pnpm run typecheck
pnpm run test         # node --import tsx --test ../../scripts/run-tests.ts
```
