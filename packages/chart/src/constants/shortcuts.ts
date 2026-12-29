/**
 * The chart's keyboard shortcuts and pointer gestures, with TradingView's labels and keys. The
 * hotkey hooks register the combos of this table with the kit `useHotkey`; menus, tooltips,
 * Quick search and the shortcuts dialog read their key text from it.
 */

/** Where a shortcut works: the focused chart, a running bar replay, a selected drawing, a table drawing's cell. */
export type ShortcutScope = "chart" | "replay" | "selection" | "table_cell";

/** The shortcuts dialog's groups. */
export type ShortcutGroup = "chart" | "drawings";

export type ShortcutModifier = "mod" | "alt" | "shift";

/** A pointer action a shortcut is made of. */
export type ShortcutGesture =
  | "scroll"
  | "click"
  | "double_click"
  | "drag"
  | "draw"
  | "eraser"
  | "move_point"
  | "wheel_click"
  | "hold"
  | "rectangle"
  | "ellipse"
  | "trendline_or_channel";

/**
 * One way to trigger a shortcut. `combo` is in the kit `useHotkey` syntax (`mod` is Cmd on
 * Apple platforms, Ctrl elsewhere). `letter` is any letter key and `digit` any digit or ","
 * without modifiers (type-to-search). `gesture` is a pointer action with modifiers held.
 */
export type ShortcutKeys =
  | { kind: "combo"; combo: string }
  | { kind: "letter" }
  | { kind: "digit" }
  | {
      kind: "gesture";
      modifiers: readonly ShortcutModifier[];
      gesture: ShortcutGesture;
    };

export type ChartShortcut = {
  id: string;
  label: string;
  group: ShortcutGroup;
  scope: ShortcutScope;
  keys: readonly ShortcutKeys[];
};

function combo(...combos: string[]): readonly ShortcutKeys[] {
  return combos.map((value) => ({ kind: "combo", combo: value }));
}

function gesture(
  value: ShortcutGesture,
  ...modifiers: ShortcutModifier[]
): ShortcutKeys {
  return { kind: "gesture", modifiers, gesture: value };
}

/** Every chart shortcut, in the order of TradingView's shortcut list. */
export const CHART_SHORTCUTS = [
  {
    id: "quick_search",
    label: "Open quick search",
    group: "chart",
    scope: "chart",
    keys: combo("mod+k"),
  },
  {
    id: "indicators",
    label: "Open indicators",
    group: "chart",
    scope: "chart",
    keys: combo("/"),
  },
  {
    id: "change_symbol",
    label: "Change symbol",
    group: "chart",
    scope: "chart",
    keys: [{ kind: "letter" }],
  },
  {
    id: "change_interval",
    label: "Change interval",
    group: "chart",
    scope: "chart",
    keys: [{ kind: "digit" }],
  },
  {
    id: "move_bar_left",
    label: "Move chart 1 bar to the left",
    group: "chart",
    scope: "chart",
    keys: combo("left"),
  },
  {
    id: "move_bar_right",
    label: "Move chart 1 bar to the right",
    group: "chart",
    scope: "chart",
    keys: combo("right"),
  },
  {
    id: "zoom_in",
    label: "Zoom in",
    group: "chart",
    scope: "chart",
    keys: combo("mod+up"),
  },
  {
    id: "zoom_out",
    label: "Zoom out",
    group: "chart",
    scope: "chart",
    keys: combo("mod+down"),
  },
  {
    id: "scroll_chart",
    label: "Move chart to the left or right",
    group: "chart",
    scope: "chart",
    keys: [gesture("scroll", "shift")],
  },
  {
    id: "zoom_at_cursor",
    label: "Zoom at cursor",
    group: "chart",
    scope: "chart",
    keys: [gesture("scroll", "mod")],
  },
  {
    id: "replay_play_pause",
    label: "Play or pause bar replay",
    group: "chart",
    scope: "replay",
    keys: combo("shift+down"),
  },
  {
    id: "replay_step",
    label: "Step forward in bar replay",
    group: "chart",
    scope: "replay",
    keys: combo("shift+right"),
  },
  {
    id: "move_further_left",
    label: "Move chart further to the left",
    group: "chart",
    scope: "chart",
    keys: combo("mod+left"),
  },
  {
    id: "move_further_right",
    label: "Move chart further to the right",
    group: "chart",
    scope: "chart",
    keys: combo("mod+right"),
  },
  {
    id: "first_bar",
    label: "Move chart to the first bar",
    group: "chart",
    scope: "chart",
    keys: combo("alt+shift+left"),
  },
  {
    id: "last_bar",
    label: "Move chart to the last bar",
    group: "chart",
    scope: "chart",
    keys: combo("alt+shift+right"),
  },
  {
    id: "undo",
    label: "Undo",
    group: "chart",
    scope: "chart",
    keys: combo("mod+z"),
  },
  {
    id: "redo",
    label: "Redo",
    group: "chart",
    scope: "chart",
    keys: combo("mod+y"),
  },
  {
    id: "maximize_pane",
    label: "Maximize or minimize pane",
    group: "chart",
    scope: "chart",
    keys: [gesture("double_click")],
  },
  {
    id: "collapse_pane",
    label: "Collapse or expand pane",
    group: "chart",
    scope: "chart",
    keys: [gesture("double_click", "mod")],
  },
  {
    id: "create_alert",
    label: "Create alert",
    group: "chart",
    scope: "chart",
    keys: combo("alt+a"),
  },
  {
    id: "go_to_date",
    label: "Go to date",
    group: "chart",
    scope: "chart",
    keys: combo("alt+g"),
  },
  {
    id: "download_image",
    label: "Download chart image",
    group: "chart",
    scope: "chart",
    keys: combo("mod+alt+s"),
  },
  {
    id: "copy_image",
    label: "Copy chart image",
    group: "chart",
    scope: "chart",
    keys: combo("mod+shift+s"),
  },
  {
    id: "reset_view",
    label: "Reset chart view",
    group: "chart",
    scope: "chart",
    keys: combo("alt+r"),
  },
  {
    id: "reset_time_scale",
    label: "Reset time scale",
    group: "chart",
    scope: "chart",
    keys: combo("mod+alt+q"),
  },
  {
    id: "invert_scale",
    label: "Invert scale",
    group: "chart",
    scope: "chart",
    keys: combo("alt+i"),
  },
  {
    id: "log_scale",
    label: "Logarithmic",
    group: "chart",
    scope: "chart",
    keys: combo("alt+l"),
  },
  {
    id: "percent_scale",
    label: "Percent",
    group: "chart",
    scope: "chart",
    keys: combo("alt+p"),
  },
  {
    id: "fullscreen",
    label: "Fullscreen",
    group: "chart",
    scope: "chart",
    keys: combo("shift+f"),
  },
  {
    id: "keyboard_shortcuts",
    label: "Keyboard shortcuts",
    group: "chart",
    scope: "chart",
    keys: combo("mod+/"),
  },
  {
    id: "demonstration_cursor",
    label: "Draw with demonstration cursor",
    group: "drawings",
    scope: "chart",
    keys: [gesture("draw", "alt")],
  },
  {
    id: "partial_erase",
    label: "Partially erase",
    group: "drawings",
    scope: "chart",
    keys: [gesture("eraser", "mod")],
  },
  {
    id: "gann_box_fixed",
    label: "Gann box in fixed increments",
    group: "drawings",
    scope: "chart",
    keys: [gesture("hold", "shift")],
  },
  {
    id: "measure",
    label: "Measure tool",
    group: "drawings",
    scope: "chart",
    keys: [gesture("click", "shift")],
  },
  {
    id: "copy_object",
    label: "Copy selected object",
    group: "drawings",
    scope: "selection",
    keys: combo("mod+c"),
  },
  {
    id: "paste_object",
    label: "Paste",
    group: "drawings",
    scope: "chart",
    keys: combo("mod+v"),
  },
  {
    id: "remove_object",
    label: "Remove object",
    group: "drawings",
    scope: "selection",
    keys: [...combo("delete", "backspace"), gesture("wheel_click")],
  },
  {
    id: "magnet_temporarily",
    label: "Magnet temporarily",
    group: "drawings",
    scope: "chart",
    keys: [gesture("move_point", "mod")],
  },
  {
    id: "hide_drawings",
    label: "Hide all drawings",
    group: "drawings",
    scope: "chart",
    keys: combo("mod+alt+h"),
  },
  {
    id: "clone_drawing",
    label: "Clone drawing",
    group: "drawings",
    scope: "selection",
    keys: [gesture("drag", "mod")],
  },
  {
    id: "select_multiple",
    label: "Select multiple drawings",
    group: "drawings",
    scope: "chart",
    keys: [gesture("click", "mod")],
  },
  {
    id: "move_straight",
    label: "Move drawing only horizontally or vertically",
    group: "drawings",
    scope: "selection",
    keys: [gesture("drag", "shift")],
  },
  {
    id: "move_selection",
    label: "Move selected drawing with arrow keys",
    group: "drawings",
    scope: "selection",
    keys: combo("up", "down", "left", "right"),
  },
  {
    id: "trend_line",
    label: "Trendline",
    group: "drawings",
    scope: "chart",
    keys: combo("alt+t"),
  },
  {
    id: "horizontal_line",
    label: "Horizontal line",
    group: "drawings",
    scope: "chart",
    keys: combo("alt+h"),
  },
  {
    id: "horizontal_ray",
    label: "Horizontal ray",
    group: "drawings",
    scope: "chart",
    keys: combo("alt+j"),
  },
  {
    id: "vertical_line",
    label: "Vertical line",
    group: "drawings",
    scope: "chart",
    keys: combo("alt+v"),
  },
  {
    id: "cross_line",
    label: "Crossline",
    group: "drawings",
    scope: "chart",
    keys: combo("alt+c"),
  },
  {
    id: "fib_retracement",
    label: "Fib retracement",
    group: "drawings",
    scope: "chart",
    keys: combo("alt+f"),
  },
  {
    id: "rectangle",
    label: "Rectangle",
    group: "drawings",
    scope: "chart",
    keys: combo("alt+shift+r"),
  },
  {
    id: "square",
    label: "Square",
    group: "drawings",
    scope: "chart",
    keys: [gesture("rectangle", "shift")],
  },
  {
    id: "circle",
    label: "Circle",
    group: "drawings",
    scope: "chart",
    keys: [gesture("ellipse", "shift")],
  },
  {
    id: "draw_straight",
    label: "Draw at 45 degrees or horizontally",
    group: "drawings",
    scope: "chart",
    keys: [gesture("trendline_or_channel", "shift")],
  },
  {
    id: "table_cell",
    label: "Switch between cells in table drawing",
    group: "drawings",
    scope: "table_cell",
    keys: combo("tab", "shift+tab"),
  },
] as const satisfies readonly ChartShortcut[];

export type ChartShortcutId = (typeof CHART_SHORTCUTS)[number]["id"];

/** The table row of `id`. */
export function chartShortcut(id: ChartShortcutId): ChartShortcut {
  const shortcut = CHART_SHORTCUTS.find((row) => row.id === id);
  if (shortcut === undefined) {
    throw new Error(`Unknown chart shortcut ${id}`);
  }
  return shortcut;
}

/** The `useHotkey` combos of `id`, in table order; empty for pointer-only shortcuts. */
export function shortcutCombos(id: ChartShortcutId): string[] {
  return chartShortcut(id).keys.flatMap((keys) =>
    keys.kind === "combo" ? [keys.combo] : []
  );
}

/** The first `useHotkey` combo of `id`, for a shortcut that has a keyboard combo. */
export function shortcutCombo(id: ChartShortcutId): string {
  const [first] = shortcutCombos(id);
  if (first === undefined) {
    throw new Error(`Chart shortcut ${id} has no key combo`);
  }
  return first;
}

/** The parts of a `KeyboardEvent` a shortcut is matched on. */
export type ShortcutKeyEvent = Pick<
  KeyboardEvent,
  "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
>;

const KEY_ALIASES: Readonly<Partial<Record<string, string>>> = {
  esc: "escape",
  space: " ",
  up: "arrowup",
  down: "arrowdown",
  left: "arrowleft",
  right: "arrowright",
};

/**
 * Whether `event` is `value` (a `useHotkey` combo), with the kit's rules: exact modifiers,
 * Shift free for a key without case ("/"), and a letter or digit also matched by its physical
 * key when the layout types a non-Latin character.
 */
function matchesCombo(
  event: ShortcutKeyEvent,
  value: string,
  apple: boolean
): boolean {
  const parts = value.split("+");
  const name = parts.pop() ?? "";
  const mod = parts.includes("mod");
  const shift = parts.includes("shift");
  if (
    event.ctrlKey !== (mod && !apple) ||
    event.metaKey !== (mod && apple) ||
    event.altKey !== parts.includes("alt")
  ) {
    return false;
  }
  const key = KEY_ALIASES[name] ?? name;
  const caseless = key.length === 1 && key.toLowerCase() === key.toUpperCase();
  if (caseless ? shift && !event.shiftKey : event.shiftKey !== shift) {
    return false;
  }
  const pressed = event.key.toLowerCase();
  if (pressed === key) {
    return true;
  }
  const latin = pressed.length === 1 && pressed.charCodeAt(0) < 128;
  const code = /^[a-z]$/.test(key)
    ? `Key${key.toUpperCase()}`
    : /^[0-9]$/.test(key)
      ? `Digit${key}`
      : null;
  return code !== null && !latin && event.code === code;
}

function withoutModifiers(event: ShortcutKeyEvent): boolean {
  return !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
}

function matchesKeys(
  event: ShortcutKeyEvent,
  keys: ShortcutKeys,
  apple: boolean
): boolean {
  switch (keys.kind) {
    case "combo":
      return matchesCombo(event, keys.combo, apple);
    case "letter":
      return withoutModifiers(event) && /^\p{L}$/u.test(event.key);
    case "digit":
      return withoutModifiers(event) && /^[0-9,]$/.test(event.key);
    case "gesture":
      return false;
  }
}

/** The shortcuts of `scope` that `event` triggers. */
export function matchingShortcuts(
  event: ShortcutKeyEvent,
  scope: ShortcutScope,
  apple: boolean
): ChartShortcut[] {
  return CHART_SHORTCUTS.filter(
    (row) =>
      row.scope === scope &&
      row.keys.some((keys) => matchesKeys(event, keys, apple))
  );
}

/**
 * The shortcut `event` triggers: the first of `scopes` (highest precedence first, as
 * `["selection", "replay", "chart"]`) with a matching shortcut decides; `null` when none does.
 */
export function resolveShortcut(
  event: ShortcutKeyEvent,
  scopes: readonly ShortcutScope[],
  apple: boolean
): ChartShortcut | null {
  for (const scope of scopes) {
    const [shortcut] = matchingShortcuts(event, scope, apple);
    if (shortcut !== undefined) {
      return shortcut;
    }
  }
  return null;
}

const KEY_NAMES: Readonly<Partial<Record<string, string>>> = {
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
  delete: "Delete",
  backspace: "Backspace",
  tab: "Tab",
  esc: "Esc",
  escape: "Esc",
  space: "Space",
};

function modifierName(modifier: ShortcutModifier, apple: boolean): string {
  switch (modifier) {
    case "mod":
      return apple ? "⌘" : "Ctrl";
    case "alt":
      return apple ? "⌥" : "Alt";
    case "shift":
      return "Shift";
  }
}

const GESTURE_NAMES: Readonly<Record<ShortcutGesture, string>> = {
  scroll: "Scroll",
  click: "Click",
  double_click: "Double-click",
  drag: "Drag",
  draw: "Draw",
  eraser: "Eraser",
  move_point: "Move a point",
  wheel_click: "Wheel click",
  hold: "Hold",
  rectangle: "Rectangle",
  ellipse: "Ellipse",
  trendline_or_channel: "Trendline/channel",
};

const MODIFIER_ORDER: readonly ShortcutModifier[] = ["mod", "alt", "shift"];

function modifiersText(
  modifiers: readonly ShortcutModifier[],
  apple: boolean
): string[] {
  return MODIFIER_ORDER.filter((modifier) => modifiers.includes(modifier)).map(
    (modifier) => modifierName(modifier, apple)
  );
}

/**
 * The keys as the kit `ActionMenu` `shortcut` and the shortcuts dialog show them, joined by
 * "+": "Ctrl+Alt+S" (Apple: "⌘+⌥+S"), "Shift+Scroll", "Any letter key".
 */
export function shortcutKeysText(keys: ShortcutKeys, apple: boolean): string {
  switch (keys.kind) {
    case "combo": {
      const parts = keys.combo.split("+");
      const name = parts.pop() ?? "";
      const modifiers = MODIFIER_ORDER.filter((modifier) =>
        parts.includes(modifier)
      );
      return [
        ...modifiersText(modifiers, apple),
        KEY_NAMES[name] ?? name.toUpperCase(),
      ].join("+");
    }
    case "letter":
      return "Any letter key";
    case "digit":
      return "Any number key or ,";
    case "gesture":
      return [
        ...modifiersText(keys.modifiers, apple),
        GESTURE_NAMES[keys.gesture],
      ].join("+");
  }
}

/** The first keyboard combo of `id` as menu text; `undefined` for pointer-only shortcuts. */
export function shortcutText(
  id: ChartShortcutId,
  apple: boolean
): string | undefined {
  const keys = chartShortcut(id).keys.find((entry) => entry.kind === "combo");
  return keys === undefined ? undefined : shortcutKeysText(keys, apple);
}

/** The modifier of a key text part ("Ctrl" or "⌘", "Alt" or "⌥", "Shift"), as `modifierName` writes it. */
const MODIFIER_OF_NAME: Readonly<Partial<Record<string, ShortcutModifier>>> = {
  Ctrl: "mod",
  "⌘": "mod",
  Alt: "alt",
  "⌥": "alt",
  Shift: "shift",
};

/** The `useHotkey` key name of a key text part ("Up" → "up", "C" → "c"), the inverse of `KEY_NAMES`. */
function keyOfName(name: string): string {
  for (const [key, text] of Object.entries(KEY_NAMES)) {
    if (text === name) {
      return key;
    }
  }
  return name.toLowerCase();
}

/**
 * Whether `event` is the key `text`, written as `shortcutKeysText` writes a combo: "L",
 * "Shift+C", "Ctrl+Alt+S" (Apple: "⌘+⌥+S"). It reads the `shortcut` of a consumer's menu row,
 * so the row runs from the key it shows. Matching follows the chart's combos (exact
 * modifiers; a letter also by its physical key on a non-Latin layout).
 */
export function matchesShortcutText(
  event: ShortcutKeyEvent,
  text: string,
  apple: boolean
): boolean {
  const parts = text.split("+");
  const name = parts.pop() ?? "";
  if (name === "") {
    return false;
  }
  const modifiers: ShortcutModifier[] = [];
  for (const part of parts) {
    const modifier = MODIFIER_OF_NAME[part];
    if (modifier === undefined) {
      return false;
    }
    modifiers.push(modifier);
  }
  return matchesCombo(event, [...modifiers, keyOfName(name)].join("+"), apple);
}
