# @ltx-lab/chart design decisions

These pages record the design decisions of `@ltx-lab/chart`: how the chart behaves, what it leaves out on purpose, and the defaults it ships with. Each page covers one topic and lists its decisions as records in one format.

Some decisions apply to one page of a consumer app (an app that embeds the chart): the trade page, the lead control page (also "the lead page") or the "Add chart" page with several charts.

## Precedence

The chart is its own product. TradingView is a reference for elements the chart does not have yet, not a specification.

- Where these pages and TradingView differ, these pages win.
- Behaviour the chart already had stays unless a documented decision changes it.

## Status values

| Status   | Meaning                                                                              |
| -------- | ------------------------------------------------------------------------------------ |
| Accepted | Decided and built; the decision is in force.                                         |
| Planned  | Decided, not built yet. The Status line may add what is still missing or still open. |

## Record format

Every decision is one record:

```markdown
### Short decision title

**Status:** Accepted

**Decision:** The rule, in present tense.

**Why:** The reason, where one is recorded.
```

- A planned record reads `**Status:** Planned — <what is still missing or still open>`. The part after the dash is optional.
- The Why line appears only where a reason is recorded.
- Known klinecharts limits are records too, with Status Accepted and the limit named in their Why line. They sit in a "Known limits" section at the end of their page.
- Each page opens with a "Decisions on this page" table that links every record and shows its status. The records follow, grouped under topic sections.

## Contents

| Page                                                            | Covers                                                                                                | Decisions | Planned |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------: | ------: |
| [Principles](principles.md)                                     | Original behaviour, TradingView as a reference, naming, label precision and readability, verification |        10 |       0 |
| [Scope](scope.md)                                               | Own concepts the chart keeps, and TradingView elements it does not support                            |        14 |       1 |
| [Defaults](defaults.md)                                         | Default values of settings, Display rows, PnL panes and the forecast                                  |         7 |       1 |
| [Toolbars and menus](toolbars-and-menus.md)                     | Toolbars, Display menu, Plus button and menus, order shortcuts, order line editing, phones            |        13 |       6 |
| [Legend and indicators](legend-and-indicators.md)               | Legend rows, Indicators dialog, indicator sources, drawing tools, klinecharts                         |        12 |       4 |
| [Trading layer](trading-layer.md)                               | Orders, positions, fills, line labels, backtest runs, order book, open interest and alerts            |        18 |       6 |
| [Simulation, forecast and backtest](simulation-and-backtest.md) | Simulation placement and access, runs and results, the forecast tool, in-browser backtests            |        21 |       6 |
| [PnL charts](pnl-charts.md)                                     | The shared `PnlChart` and the PnL panes on the candle chart                                           |         8 |       0 |
| [Styling and UI kit](styling.md)                                | ui-kit visuals, corners, sizes and compact controls                                                   |         7 |       1 |
| [Messages](messages.md)                                         | Typed callbacks instead of pop-ups of the chart's own                                                 |         4 |       0 |
| **Total**                                                       |                                                                                                       |   **114** |  **25** |

## Proposing a change

- A request that changes existing behaviour needs a documented decision first; see [Original behaviour wins](principles.md#original-behaviour-wins).
- Every new product decision goes into the matching page as a record in the [record format](#record-format), with a row in that page's "Decisions on this page" table.
- For how a chart change is verified, see [Verification](principles.md#verification).
