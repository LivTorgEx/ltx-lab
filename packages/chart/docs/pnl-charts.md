# PnL charts

PnL charts outside the candle chart, and the PnL panes drawn on it.

## Decisions on this page

| Decision                                                               | Status   |
| ---------------------------------------------------------------------- | -------- |
| [recharts and one shared PnlChart](#recharts-and-one-shared-pnlchart)  | Accepted |
| [PnlChart look](#pnlchart-look)                                        | Accepted |
| [Backtest fees are negative](#backtest-fees-are-negative)              | Accepted |
| [PnL panes are indicators](#pnl-panes-are-indicators)                  | Accepted |
| [Backtest PnL pane](#backtest-pnl-pane)                                | Accepted |
| [Bot PnL pane](#bot-pnl-pane)                                          | Accepted |
| [One implementation, same settings](#one-implementation-same-settings) | Accepted |
| [Bot PnL steps hourly](#bot-pnl-steps-hourly)                          | Accepted |

## Charts outside the candle chart

### recharts and one shared PnlChart

**Status:** Accepted

**Decision:** Every chart outside the candle chart uses recharts. Every PnL chart in every app is the one shared ui-kit `PnlChart`: no per-app copies and no custom SVG, canvas or div charts.

### PnlChart look

**Status:** Accepted

**Decision:** `PnlChart` keeps the kit look: PnL, Max PnL and Min PnL labels, Fee as a negative line, and a dashed zero line.

### Backtest fees are negative

**Status:** Accepted

**Decision:** Backtests show fees paid negative, like live charts: the Fee line and a fill's Fee row on the Simulation and on server backtest charts, and the Fee of the Backtests page's in-browser backtest card.

## PnL panes on the candle chart

### PnL panes are indicators

**Status:** Accepted

**Decision:** The PnL panes on the candle chart are indicators, not `PnlChart`.

### Backtest PnL pane

**Status:** Accepted

**Decision:** "Backtest PnL" has its own pane under the candles on the Simulation and on every backtest chart. It can be removed like any indicator, the Indicators dialog lists it only on charts that show a run, and it follows the replay cursor.

### Bot PnL pane

**Status:** Accepted

**Decision:** "Bot PnL" comes from a "PnL on chart" toggle in every bot row, on the trade page and on the lead page. All toggled bots share one pane, with one line per bot named after the bot. Legend More → Move to moves a line to its own pane.

### One implementation, same settings

**Status:** Accepted

**Decision:** One indicator implementation serves both names. Their settings are the same line checkboxes: PnL, Long PnL, Short PnL, Min / max band and Zero line. There is no Pane select and no Source select.

### Bot PnL steps hourly

**Status:** Accepted

**Decision:** Below 1h, the "Bot PnL" lines step once per hour.

**Why:** Bot report data is hourly.
