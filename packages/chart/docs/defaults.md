# Defaults

The values the chart starts with: chart settings, Display rows, PnL panes and the forecast.

## Decisions on this page

| Decision                                                                                          | Status   |
| ------------------------------------------------------------------------------------------------- | -------- |
| [Navigation buttons default to Always invisible](#navigation-buttons-default-to-always-invisible) | Accepted |
| [Display rows keep their earlier defaults](#display-rows-keep-their-earlier-defaults)             | Accepted |
| [Breakeven price is disabled](#breakeven-price-is-disabled)                                       | Accepted |
| [Backtest PnL shows all lines](#backtest-pnl-shows-all-lines)                                     | Accepted |
| [Bot PnL shows only the PnL line](#bot-pnl-shows-only-the-pnl-line)                               | Accepted |
| [The shared PnL chart hides Volume](#the-shared-pnl-chart-hides-volume)                           | Accepted |
| [Forecast Swings is off](#forecast-swings-is-off)                                                 | Planned  |

## Settings

### Navigation buttons default to Always invisible

**Status:** Accepted

**Decision:** Settings → Canvas → Navigation (the zoom and scroll buttons) defaults to "Always invisible" (`canvas.navigationButtons: "hidden"`). A saved choice stays as saved. Scroll to real time keeps its current behaviour.

## Display menu

### Display rows keep their earlier defaults

**Status:** Accepted

**Decision:** Display rows the chart already had keep their earlier defaults wherever the row is shown:

- On: Open orders, Cost of positions, Historical orders, Order book lines, Price alerts, High and low marks.
- Off: Historical positions.

The new Spread row is on by default.

### Breakeven price is disabled

**Status:** Accepted

**Decision:** Display → Breakeven price is disabled, with the reason "Not provided for this account", until position data carries a breakeven price.

## PnL

### Backtest PnL shows all lines

**Status:** Accepted

**Decision:** "Backtest PnL" is on whenever a run is shown, with all five lines on.

### Bot PnL shows only the PnL line

**Status:** Accepted

**Decision:** "Bot PnL" shows only the PnL line. Long PnL, Short PnL, Min / max band and Zero line start unchecked.

### The shared PnL chart hides Volume

**Status:** Accepted

**Decision:** The shared PnL chart hides Volume.

## Forecast

### Forecast Swings is off

**Status:** Planned

**Decision:** Forecast Swings defaults to 0 (off).
