# Messages

How the chart reports outcomes and errors: it shows no messages of its own and hands every message to the app.

## Decisions on this page

| Decision                                                                    | Status   |
| --------------------------------------------------------------------------- | -------- |
| [No pop-ups or toasts of its own](#no-pop-ups-or-toasts-of-its-own)         | Accepted |
| [Messages go through typed callbacks](#messages-go-through-typed-callbacks) | Accepted |
| [Dialogs and menus are not pop-ups](#dialogs-and-menus-are-not-pop-ups)     | Accepted |
| [Toasts at the bottom right](#toasts-at-the-bottom-right)                   | Accepted |

## Chart

### No pop-ups or toasts of its own

**Status:** Accepted

**Decision:** The chart shows no pop-ups or toasts of its own and never needs an app-level message provider.

### Messages go through typed callbacks

**Status:** Accepted

**Decision:** Every message goes to the app through a typed callback: `onScreenshot`, `onNotice`, `onDrawingStorageError` or `adapter.onAlertError`. Without a handler the chart stays silent.

### Dialogs and menus are not pop-ups

**Status:** Accepted

**Decision:** Chart dialogs and menus (Settings, Indicators, Compare, drawing settings, Keyboard shortcuts, Quick search) are chart UI, not pop-ups.

## Apps

### Toasts at the bottom right

**Status:** Accepted

**Decision:** The apps show these messages with their own toast system, at the bottom right.
