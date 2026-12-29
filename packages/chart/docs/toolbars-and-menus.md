# Toolbars and menus

The chart's toolbars, the Display menu, the Plus button and its menus, order shortcuts, order line editing and the phone layout.

## Decisions on this page

| Decision                                                                            | Status   |
| ----------------------------------------------------------------------------------- | -------- |
| [No token name on the trade page toolbar](#no-token-name-on-the-trade-page-toolbar) | Accepted |
| [Display menu](#display-menu)                                                       | Accepted |
| [Plus button placement](#plus-button-placement)                                     | Accepted |
| [Add alert row and menu width](#add-alert-row-and-menu-width)                       | Accepted |
| [Stop market order in the Plus menu](#stop-market-order-in-the-plus-menu)           | Planned  |
| [Close Stop Market rows in hedge mode](#close-stop-market-rows-in-hedge-mode)       | Planned  |
| [Double-click maximizes a pane](#double-click-maximizes-a-pane)                     | Accepted |
| [Trading-first order keys](#trading-first-order-keys)                               | Planned  |
| [Shortcuts live in the app settings](#shortcuts-live-in-the-app-settings)           | Planned  |
| [Busy look while an order changes](#busy-look-while-an-order-changes)               | Planned  |
| [Esc discards an order line drag](#esc-discards-an-order-line-drag)                 | Planned  |
| [One chart on phones](#one-chart-on-phones)                                         | Accepted |
| [Crosshair line through the Plus button](#crosshair-line-through-the-plus-button)   | Accepted |

## Toolbars

### No token name on the trade page toolbar

**Status:** Accepted

**Decision:** The trade page's top toolbar has no token name and no symbol search button; Compare moves into that place. Lead and backtest charts keep their toolbar name. The chart gives the consumer an option to hide the name.

### Display menu

**Status:** Accepted

**Decision:** An exchange-style "Display" menu next to Indicators replaces the chart's old settings modal for layer toggles. A row shows only while the layer that draws it is mounted on that chart.

## Plus button and menus

### Plus button placement

**Status:** Accepted

**Decision:** The Plus button sits next to the crosshair price label, inside the pane, and is as tall as that label. It never narrows the axis or covers the label.

**Why:** At the label's height the button is easy to hit.

### Add alert row and menu width

**Status:** Accepted

**Decision:** The alert row in the Plus menu and in the chart right-click menu reads "Add alert at {price}…", with no symbol key. Each menu is only as wide as its rows need.

### Stop market order in the Plus menu

**Status:** Planned — still open: whether it replaces "trigger market" or comes as a second row.

**Decision:** The Plus menu offers a stop market order.

### Close Stop Market rows in hedge mode

**Status:** Planned

**Decision:** In hedge mode, each open position of the symbol gets a "Close Stop Market" row in the Plus menu, next to its "Close Limit" row. It closes that position at the Plus price and never opens a new one.

## Panes

### Double-click maximizes a pane

**Status:** Accepted

**Decision:** A plain double-click on a pane maximizes or restores it. The double-click that finishes a drawing does not.

## Order shortcuts

### Trading-first order keys

**Status:** Planned

**Decision:** Order shortcuts are trading-first and do not copy TradingView's keys:

| Key         | Action                                                                                               |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| B           | Market buy                                                                                           |
| S           | Market sell                                                                                          |
| L           | Limit at the cursor price: a buy below the last price, a sell above it, like the Plus menu limit row |
| T           | Trigger limit                                                                                        |
| M           | Trigger market                                                                                       |
| C / Shift+C | Close limit long / short                                                                             |
| X / Shift+X | Close stop market long / short                                                                       |

The amount presets have keys as well. The D long/short toggle is removed. One trading key table drives every key. Every Plus menu order row shows its key.

### Shortcuts live in the app settings

**Status:** Planned

**Decision:** The trade page's right order panel has no Shortcuts button. Trading keys and preset key assignment live in the app settings (Setup → Shortcuts), and the chart's Keyboard shortcuts dialog lists them in a Trading section on the trade page only.

## Order line editing

### Busy look while an order changes

**Status:** Planned

**Decision:** Order lines show the move busy look (gray line, progress, no drag) while an order is being placed, moved or removed. Failures go to the app through typed callbacks.

### Esc discards an order line drag

**Status:** Planned

**Decision:** Esc during an order line drag discards the move: the line returns and no amend is sent. After release, Esc does nothing.

## Phones

### One chart on phones

**Status:** Accepted

**Decision:** On phones (below 1024 px, where the tile header is hidden) there is no "Add chart", and only the active chart shows. Tiles added on a wider screen stay saved.

## Known limits

### Crosshair line through the Plus button

**Status:** Accepted

**Decision:** The crosshair's horizontal line runs through the Plus button. The button keeps its current drawing.

**Why:** This is a known klinecharts limit. klinecharts draws the crosshair line above every overlay, and its only layer above that line (the crosshair's own buttons) takes the press, so a press-drag that starts on the button would no longer scroll the chart.
