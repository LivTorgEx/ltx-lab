# Scope

Concepts the chart keeps as its own instead of copying TradingView, and the TradingView elements it does not support.

## Decisions on this page

| Decision                                                                                        | Status   |
| ----------------------------------------------------------------------------------------------- | -------- |
| [Token selection is the app's own control](#token-selection-is-the-apps-own-control)            | Accepted |
| [Market picker type tabs](#market-picker-type-tabs)                                             | Accepted |
| [Compare uses the token selection component](#compare-uses-the-token-selection-component)       | Accepted |
| [Legend actions are klinecharts icon buttons](#legend-actions-are-klinecharts-icon-buttons)     | Accepted |
| [Multiple charts through "Add chart"](#multiple-charts-through-add-chart)                       | Accepted |
| [No Range bars](#no-range-bars)                                                                 | Accepted |
| [No tick intervals](#no-tick-intervals)                                                         | Accepted |
| [No seconds intervals](#no-seconds-intervals)                                                   | Accepted |
| [Visibility lists only the supported intervals](#visibility-lists-only-the-supported-intervals) | Planned  |
| [Only intervals the data providers supply](#only-intervals-the-data-providers-supply)           | Accepted |
| [No data layer](#no-data-layer)                                                                 | Accepted |
| [No maximize or fullscreen overlay](#no-maximize-or-fullscreen-overlay)                         | Accepted |
| [No TradingView branding](#no-tradingview-branding)                                             | Accepted |
| [No onboarding tip balloons](#no-onboarding-tip-balloons)                                       | Accepted |

## Own concepts

### Token selection is the app's own control

**Status:** Accepted

**Decision:** Token selection and view are the app's own controls, not a TradingView symbol search. On the trade page, the tile header's Market picker is the only token selection.

### Market picker type tabs

**Status:** Accepted

**Decision:** A click on a type tab of the Market picker keeps the original behaviour: it switches the chart to the first market of that type.

### Compare uses the token selection component

**Status:** Accepted

**Decision:** Compare uses the same token selection component and style: the kit market picker popover, opened from an icon button. There is no custom "Compare symbol" dialog and no per-row menu in the picker. Picking a symbol adds it on the Same % scale; the compare legend row's More → Pin to scale changes its scale later.

### Legend actions are klinecharts icon buttons

**Status:** Accepted

**Decision:** Legend indicator actions are klinecharts' small icon buttons, placed right after the indicator name and inputs: show/hide, settings, remove and more. There are no big custom buttons and no floating button box.

### Multiple charts through "Add chart"

**Status:** Accepted

**Decision:** Multiple charts use the app's own "Add chart": up to 4 charts on one page, and each one can be added and closed. There is no TradingView layout grid or layout menu. Every chart feature must work on this page.

## Not supported or removed

### No Range bars

**Status:** Accepted

**Decision:** The chart has no Range bars: no RANGES section (1R to 1000R) in the interval menu and no Range chart type. A stored Range type loads as candles.

### No tick intervals

**Status:** Accepted

**Decision:** There are no tick intervals (TICKS).

### No seconds intervals

**Status:** Accepted

**Decision:** There are no seconds intervals.

### Visibility lists only the supported intervals

**Status:** Planned — the Ranges row is still shown.

**Decision:** Settings → Visibility (drawings and indicators) lists only Minutes, Hours, Days, Weeks and Months. It has no Ranges, Ticks or Seconds rows.

### Only intervals the data providers supply

**Status:** Accepted

**Decision:** The interval menu lists only the intervals the data providers supply. Intervals that only TradingView has (for example 2m, 10m, 45m, 3h) are not added.

### No data layer

**Status:** Accepted

**Decision:** The chart has no data layer: no right toolbar strip, no Object tree, no Data window, no Alt+D and no pane-edge sidebar toggle. The canvas uses the full width, and a stored sidebar setting is ignored.

### No maximize or fullscreen overlay

**Status:** Accepted

**Decision:** The chart root has no maximize or fullscreen overlay. Shift+F asks the browser for document fullscreen, and the chart keeps its place in the page.

### No TradingView branding

**Status:** Accepted

**Decision:** There are no TradingView logos, watermark or branding.

### No onboarding tip balloons

**Status:** Accepted

**Decision:** There are no onboarding tip balloons.

**Why:** They are pop-ups; see [Messages](messages.md).

---

**Related:** [Messages](messages.md)
