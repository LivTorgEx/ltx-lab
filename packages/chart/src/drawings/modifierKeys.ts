/**
 * The modifier keys held right now. Klinecharts overlay events carry no modifier keys, so the
 * drawing controller reads them here (Shift constraints and straight moves, Ctrl / Cmd clone,
 * multi-select and temporary magnet, Alt demonstration cursor, Ctrl / Cmd partial erase).
 * `mod` is Ctrl, or Cmd on Apple platforms, as in the shortcut table (`constants/shortcuts.ts`).
 */
export type ModifierKeyState = {
  shift: boolean;
  alt: boolean;
  mod: boolean;
};

export const NO_MODIFIER_KEYS: ModifierKeyState = {
  shift: false,
  alt: false,
  mod: false,
};

/** The modifier keys of a key or pointer event. */
export type ModifierKeyEvent = Pick<
  KeyboardEvent,
  "shiftKey" | "altKey" | "ctrlKey" | "metaKey"
>;

/** The modifier state an event reports. */
export function modifierKeysOf(event: ModifierKeyEvent): ModifierKeyState {
  return {
    shift: event.shiftKey,
    alt: event.altKey,
    mod: event.ctrlKey || event.metaKey,
  };
}

function sameModifierKeys(
  left: ModifierKeyState,
  right: ModifierKeyState
): boolean {
  return (
    left.shift === right.shift &&
    left.alt === right.alt &&
    left.mod === right.mod
  );
}

/** The modifier keys held, and a subscription to their changes. */
export type ModifierKeys = {
  get: () => ModifierKeyState;
  subscribe: (listener: () => void) => () => void;
};

type ModifierEventName = "keydown" | "keyup" | "pointerdown" | "pointermove";

/** Where key and pointer events arrive (`document`). */
export type ModifierEventSource = {
  addEventListener(
    type: ModifierEventName,
    listener: (event: ModifierKeyEvent) => void,
    options: { capture: boolean }
  ): void;
};

/** Where focus loss is reported (`window`): keys released elsewhere never send `keyup`. */
export type ModifierBlurSource = {
  addEventListener(type: "blur", listener: () => void): void;
};

/**
 * Tracks the modifier keys from every key and pointer event of `events` (captured, so a
 * handler that stops the event does not hide it), and clears them when `blur` reports that
 * the page lost focus.
 */
export function createModifierKeys(
  events: ModifierEventSource,
  blur: ModifierBlurSource
): ModifierKeys {
  let state = NO_MODIFIER_KEYS;
  const listeners = new Set<() => void>();
  const set = (next: ModifierKeyState) => {
    if (!sameModifierKeys(state, next)) {
      state = next;
      listeners.forEach((listener) => listener());
    }
  };
  const fromEvent = (event: ModifierKeyEvent) => set(modifierKeysOf(event));
  const names: readonly ModifierEventName[] = [
    "keydown",
    "keyup",
    "pointerdown",
    "pointermove",
  ];
  names.forEach((name) =>
    events.addEventListener(name, fromEvent, { capture: true })
  );
  blur.addEventListener("blur", () => set(NO_MODIFIER_KEYS));

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

let shared: ModifierKeys | null = null;

/**
 * The modifier keys of the page, tracked from `document` and `window` once for every chart.
 * Call it in effects and handlers, never during render (no document on the server).
 */
export function sharedModifierKeys(): ModifierKeys {
  if (shared === null) {
    shared = createModifierKeys(document, window);
  }
  return shared;
}
