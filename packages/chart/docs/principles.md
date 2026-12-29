# Principles

General rules that apply to every part of the chart. The other pages build on them.

## Decisions on this page

| Decision                                                                                                | Status   |
| ------------------------------------------------------------------------------------------------------- | -------- |
| [Original behaviour wins](#original-behaviour-wins)                                                     | Accepted |
| [TradingView is the reference for missing elements](#tradingview-is-the-reference-for-missing-elements) | Accepted |
| [Add an element only when it is needed](#add-an-element-only-when-it-is-needed)                         | Accepted |
| [One general chart library](#one-general-chart-library)                                                 | Accepted |
| [No invented namespace names](#no-invented-namespace-names)                                             | Accepted |
| [No exchange or provider identity](#no-exchange-or-provider-identity)                                   | Accepted |
| [Price labels use the symbol's price precision](#price-labels-use-the-symbols-price-precision)          | Accepted |
| [Every label is readable in full](#every-label-is-readable-in-full)                                     | Accepted |
| [Browser check of every changed element](#browser-check-of-every-changed-element)                       | Accepted |
| [Partly covered tick labels](#partly-covered-tick-labels)                                               | Accepted |

## Product

### Original behaviour wins

**Status:** Accepted

**Decision:** Behaviour the chart had before the TradingView parity work stays. A request to change it needs a documented decision first; until then the difference is not a bug.

### TradingView is the reference for missing elements

**Status:** Accepted

**Decision:** For an element the chart does not have yet, TradingView is the reference for placement and element set. For example, the linear / log / % switches sit where TradingView has them, not in a header group of the chart's own.

### Add an element only when it is needed

**Status:** Accepted

**Decision:** An element is added only when it is needed. TradingView parity alone never justifies an extra that shrinks the chart or duplicates an app feature.

### One general chart library

**Status:** Accepted

**Decision:** This is a general chart library. It reuses the existing components, overlays, indicators and data shapes. An adapter converts each new data source (browser backtest, forecast, bot report) to the shape the existing components already use. There are no parallel component sets.

## Naming and neutrality

### No invented namespace names

**Status:** Accepted

**Decision:** Folders, components, types, presets and functions get no invented namespace names (such as "lab").

### No exchange or provider identity

**Status:** Accepted

**Decision:** Code, tests, fixtures, comments and docs carry no exchange or provider identity. They use neutral keys.

## Labels

### Price labels use the symbol's price precision

**Status:** Accepted

**Decision:** Every price label on the price axis and on the chart uses the symbol's price precision. This covers every element: last price, crosshair, high and low, order and position lines, alerts, drawings and their coordinates, indicators, compare, forecast, and backtest fills and popovers.

### Every label is readable in full

**Status:** Accepted

**Decision:** Every label is readable in full. No label is clipped, and no label merges with a tick label behind it.

## Verification

### Browser check of every changed element

**Status:** Accepted

**Decision:** A chart change counts as verified only after a browser check of every changed element: in both consumer apps, on the "Add chart" page, at desktop width and at 390 px. Type checks and unit tests are not verification.

## Known limits

### Partly covered tick labels

**Status:** Accepted

**Decision:** A tick label that a price-axis label covers only in part may show its uncovered part above or below that label, as klinecharts' last price label does.

**Why:** This is a known klinecharts limit.
