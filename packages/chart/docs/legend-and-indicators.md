# Legend and indicators

The legend rows, the Indicators dialog, where chart indicators come from, and how the chart treats klinecharts.

## Decisions on this page

| Decision                                                                                            | Status   |
| --------------------------------------------------------------------------------------------------- | -------- |
| [Legend rows show inputs only](#legend-rows-show-inputs-only)                                       | Accepted |
| [Status line background per row](#status-line-background-per-row)                                   | Accepted |
| [High and low marks under the legend](#high-and-low-marks-under-the-legend)                         | Accepted |
| [Fuzzy search](#fuzzy-search)                                                                       | Accepted |
| [No Profiles tab or script type tabs](#no-profiles-tab-or-script-type-tabs)                         | Accepted |
| [QuantFlow program or shared built-in](#quantflow-program-or-shared-built-in)                       | Planned  |
| [TypeScript-only indicators carry a flag](#typescript-only-indicators-carry-a-flag)                 | Planned  |
| [QuantFlow gaps are closed in QuantFlow](#quantflow-gaps-are-closed-in-quantflow)                   | Accepted |
| [Indicator builder uses the existing storage](#indicator-builder-uses-the-existing-storage)         | Planned  |
| [Gann square (fixed)](#gann-square-fixed)                                                           | Planned  |
| [klinecharts is never patched](#klinecharts-is-never-patched)                                       | Accepted |
| [Indicator value labels can cover the last price](#indicator-value-labels-can-cover-the-last-price) | Accepted |

## Legend

### Legend rows show inputs only

**Status:** Accepted

**Decision:** A legend row shows the indicator name and its visible inputs only, never its internal parameters. Every indicator can be removed from its legend row.

### Status line background per row

**Status:** Accepted

**Decision:** Status line Background is drawn per legend row, as TradingView does: each row (the symbol row, each indicator and compare row, the status rows) gets its own box behind its text, not one block behind all rows.

### High and low marks under the legend

**Status:** Accepted

**Decision:** When the legend covers the high or low mark's own place, the mark moves under its price, and its text may then lie over neighbouring candles. It keeps its current look for now.

## Indicators dialog

### Fuzzy search

**Status:** Accepted

**Decision:** The Indicators dialog search is a fuzzy search. A row is found by its shown name, its full indicator name (for example "Relative Strength Index" finds "RSI") and its short name, with partial words, any word order and small typos. The best matches come first. The shown names stay as they are. Full names come only from the project's TA library or the indicator's TradingView name.

### No Profiles tab or script type tabs

**Status:** Accepted

**Decision:** The Indicators dialog has no Profiles tab and no script type tabs. The volume profile indicators are listed and searched with every other indicator. Fixed range volume profile is a drawing tool, in the drawing toolbar only.

## Indicator sources

### QuantFlow program or shared built-in

**Status:** Planned

**Decision:** Every chart indicator is either a QuantFlow program or a built-in with identical Rust and TypeScript implementations that QuantFlow can reach. A faithful TypeScript port of the project's Rust TA library is fine.

### TypeScript-only indicators carry a flag

**Status:** Planned

**Decision:** A TypeScript-only indicator carries a flag: strategy-usable or UI-only. A UI-only indicator can never be reached from a strategy.

### QuantFlow gaps are closed in QuantFlow

**Status:** Accepted

**Decision:** An indicator that QuantFlow cannot express is a QuantFlow gap to close, not a chart-only shortcut.

### Indicator builder uses the existing storage

**Status:** Planned

**Decision:** An indicator builder saves through the existing indicator storage, with no database changes.

## Drawing tools

### Gann square (fixed)

**Status:** Planned

**Decision:** In the Gann square (fixed), the second handle sits on the innermost arc and sets the size. The square stays a square on screen.

## klinecharts

### klinecharts is never patched

**Status:** Accepted

**Decision:** klinecharts is never patched. A fix uses only klinecharts' public API and the chart's own code. Where only a patch could change a behaviour, the klinecharts behaviour stays.

## Known limits

### Indicator value labels can cover the last price

**Status:** Accepted

**Decision:** Indicator value labels on the price axis are drawn by klinecharts and can cover the last price label and countdown. The behaviour stays as it is, klinecharts is not patched for it, and it is re-checked on each new klinecharts version.

**Why:** This is a known klinecharts limit, still present in klinecharts 10.1.1 and in upstream main (checked 2026-12-25).
