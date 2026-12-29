# Trading layer

Orders, positions, fills and alerts on the chart, and the order book and open interest data drawn with them.

## Decisions on this page

| Decision                                                                                                | Status   |
| ------------------------------------------------------------------------------------------------------- | -------- |
| [Fill labels show on hover only](#fill-labels-show-on-hover-only)                                       | Planned  |
| [Off-range SIM preview lines are not drawn](#off-range-sim-preview-lines-are-not-drawn)                 | Accepted |
| [SIM labels stay inside the price pane](#sim-labels-stay-inside-the-price-pane)                         | Accepted |
| [Order and trigger order labels have a fixed place](#order-and-trigger-order-labels-have-a-fixed-place) | Accepted |
| [Position, TP/SL and alert labels make room](#position-tpsl-and-alert-labels-make-room)                 | Accepted |
| [Backtests reuse the live-trading components](#backtests-reuse-the-live-trading-components)             | Accepted |
| [What a backtest chart shows](#what-a-backtest-chart-shows)                                             | Accepted |
| [Every fill of a browser run](#every-fill-of-a-browser-run)                                             | Accepted |
| [Order book data through subscribeMarketDecision](#order-book-data-through-subscribemarketdecision)     | Planned  |
| [Sizes are qty](#sizes-are-qty)                                                                         | Planned  |
| [Open interest pane](#open-interest-pane)                                                               | Planned  |
| [Order book lines](#order-book-lines)                                                                   | Planned  |
| [Order book line placement](#order-book-line-placement)                                                 | Planned  |
| [Spread block](#spread-block)                                                                           | Accepted |
| [Order book / trades panel](#order-book--trades-panel)                                                  | Accepted |
| [Order book by client fetch](#order-book-by-client-fetch)                                               | Accepted |
| [Alerts need the consumer's alert adapter](#alerts-need-the-consumers-alert-adapter)                    | Accepted |
| [One cross-app alerts feature](#one-cross-app-alerts-feature)                                           | Accepted |

## Fills

### Fill labels show on hover only

**Status:** Planned — fills currently show the label at rest.

**Decision:** Fill markers show no label at rest. The info label appears on hover only, as in the original chart. Display → Execution labels controls that hover label.

## SIM preview lines

### Off-range SIM preview lines are not drawn

**Status:** Accepted

**Decision:** SIM preview lines outside the visible price range are not drawn: no line and no label, and they are not pinned to the pane's edge.

### SIM labels stay inside the price pane

**Status:** Accepted

**Decision:** SIM labels are never drawn outside the price pane and never cut by its edges or the price axis; a SIM label wider than the pane is not drawn. In-view SIM labels stack.

## Line labels

### Order and trigger order labels have a fixed place

**Status:** Accepted

**Decision:** Open order and trigger order line labels sit at a fixed place on their own line, set only by their price and the Label alignment; no other label, the legend or a button moves, hides or swaps them. Close labels may overlap; the one under the pointer is drawn on top, with its ✖.

### Position, TP/SL and alert labels make room

**Status:** Accepted

**Decision:** Position, TP/SL and alert line labels stay on their own line. Where two would touch, the later one moves sideways along its line. A label with no free room on its line is hidden until there is room again; its line and its price on the price axis stay, and the line can still be dragged.

## Backtest runs

### Backtests reuse the live-trading components

**Status:** Accepted

**Decision:** Every backtest chart and the Simulation draw a run's filled orders and positions with the live-trading components: same triangle size, colours, hover info and click popover. There are no copies of these components.

### What a backtest chart shows

**Status:** Accepted

**Decision:** A backtest chart shows no open or unfilled orders, no cancelled orders, no labels at rest, no dots, no markers and no order table. Its fills keep the hover info label, as live fills do. Its trading rows in Display are Cost of positions and Historical orders.

### Every fill of a browser run

**Status:** Accepted

**Decision:** There are no browser-only list limits and no "lists can hold" notice. A browser run shows every fill of every position, with no "List shortened" notice. Server runs keep the server's own fill limit.

## Order book and open interest

### Order book data through subscribeMarketDecision

**Status:** Planned

**Decision:** The trade page and the lead page get order book data through the adapter's `subscribeMarketDecision`. This brings the Display rows "Order book lines" and "Spread", the lines themselves, the spread block and the Bid/Ask labels.

### Sizes are qty

**Status:** Planned

**Decision:** Open interest and order book sizes are qty (the base-token amount), never contracts. Stablecoin amounts stay as they are.

### Open interest pane

**Status:** Planned

**Decision:** Open interest shows in its own pane, with its history, in qty (base token).

### Order book lines

**Status:** Planned

**Decision:** The order book stays the Display row "Order book lines", with no Indicators entry. The row draws all 5 lines per side, the 5 biggest levels. Each line label shows only its own level's amount, never a whole-book total; the summed bid and ask amounts show only in the Spread block.

### Order book line placement

**Status:** Planned

**Decision:** Each order book line starts at its level's start time and runs to the pane's right edge. Its label sits on its own line at the right edge, with the label's bottom on the line. Order book labels get no collision placement: they may overlap each other, the legend and the high and low marks.

### Spread block

**Status:** Accepted

**Decision:** The spread is its own Display row "Spread", right after "Order book lines", on by default, shown while order book data is mounted. It draws a square block in the price pane at the current price row: the spread at price precision with its percent of the mid price, and the summed bid and ask amounts. The block wraps its text onto more rows when the pane is too narrow. It gets no collision placement.

### Order book / trades panel

**Status:** Accepted

**Decision:** The trade page gets a classic order book / trades panel, in its own column between the chart and the order panel. It is one separate component that takes only the market. Its Trades tab starts empty and fills with live trades.

**Why:** A separate component lets a later drag-and-drop page place it anywhere.

### Order book by client fetch

**Status:** Accepted

**Decision:** The order book panel loads its book only by client fetch: the browser gets it from the exchange's public API itself, never through a backend proxy.

## Alerts

### Alerts need the consumer's alert adapter

**Status:** Accepted

**Decision:** The alert layer, the Alerts settings tab, Display → Price alerts, the Alert button and the "Add alert" rows show only when the consumer passes `adapter.loadAlerts` and `onCreateAlert`.

### One cross-app alerts feature

**Status:** Accepted

**Decision:** Alerts are one cross-app feature, with one shared consumer adapter over the account alerts API. The trade page has it. A port to the lead app is proposed only after the trade page passes.
