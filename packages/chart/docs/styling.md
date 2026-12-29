# Styling and UI kit

Where the chart's visuals come from and the shape, size and layout rules they follow.

## Decisions on this page

| Decision                                                                                | Status   |
| --------------------------------------------------------------------------------------- | -------- |
| [Visuals come from ui-kit](#visuals-come-from-ui-kit)                                   | Accepted |
| [Kit components without wrappers](#kit-components-without-wrappers)                     | Accepted |
| [Square corners](#square-corners)                                                       | Planned  |
| [Equal toolbar icon heights](#equal-toolbar-icon-heights)                               | Accepted |
| [Controls never narrow the chart](#controls-never-narrow-the-chart)                     | Accepted |
| [One compact line](#one-compact-line)                                                   | Accepted |
| [Works with a global scrollbar-gutter rule](#works-with-a-global-scrollbar-gutter-rule) | Accepted |

## UI kit

### Visuals come from ui-kit

**Status:** Accepted

**Decision:** Visuals come from ui-kit components. The chart package composes them and has no `cva` or styled variants of its own. A missing style becomes a ui-kit change.

### Kit components without wrappers

**Status:** Accepted

**Decision:** Kit components are used directly, with no app or chart wrappers around them.

## Shape and size

### Square corners

**Status:** Planned — not yet verified on every surface.

**Decision:** For the first release every surface has square corners, with no rounding: dialogs, popovers, menus, pickers, tooltips, cards, panels, floating toolbars, toasts and chart info boxes. Inputs are square too: text fields, input groups, selects, comboboxes, textareas, and number, date and search fields. Rounding is never added to a surface.

### Equal toolbar icon heights

**Status:** Accepted

**Decision:** All toolbar icons have the same height.

### Controls never narrow the chart

**Status:** Accepted

**Decision:** The price-axis corner gear and other controls never narrow the chart or the price axis.

## Controls

### One compact line

**Status:** Accepted

**Decision:** Controls are one compact line, like TradingView's. State shows in a spinner or tooltip, never as badges, hint text or notes such as "not live", "not saved" or "N min old".

## Host page

### Works with a global scrollbar-gutter rule

**Status:** Accepted

**Decision:** The chart works with a consumer's global `* { scrollbar-gutter: stable }` rule and never needs it changed.
