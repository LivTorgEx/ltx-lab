import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { useChartHotkey } from "../hooks/ui/useChartHotkey";

import {
  matchingShortcuts,
  shortcutCombo,
  type ChartShortcutId,
  type ShortcutKeyEvent,
} from "../constants/shortcuts";

type Options = {
  /** Keyboard shortcuts of this chart are on (the active chart). */
  enabled: boolean;
  /** `features.typeToSearch`: a letter opens symbol search, a digit or "," the interval menu. */
  typeToSearch: boolean;
  /** Ctrl+K: Quick search. */
  onQuickSearch: () => void;
  /** "/": the Indicators dialog. */
  onIndicators: () => void;
  /** Shift+F: Fullscreen mode. */
  onFullscreen: () => void;
  /** Ctrl+/: the Keyboard shortcuts dialog. */
  onKeyboardShortcuts: () => void;
  /** Alt+A: Create alert; the key is off without it (no `onCreateAlert`). */
  onCreateAlert?: () => void;
  /** A letter typed on the chart opens symbol search with it; off without it. */
  onSymbolSearch?: (text: string) => void;
  /** A digit or "," typed on the chart opens the interval menu with it; off without it. */
  onIntervalSearch?: (text: string) => void;
};

/** Whether the page runs on an Apple platform (the kit's rule: Cmd is `mod` there). */
export function isApplePlatform(): boolean {
  return (
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad|iPod/.test(navigator.userAgent)
  );
}

const subscribeNothing = () => () => undefined;
const notApple = () => false;

/**
 * Whether shortcut texts use the Apple key names ("⌘" for `mod`); `false` on the server and
 * while hydrating, so the server text matches.
 */
export function useApplePlatform(): boolean {
  return useSyncExternalStore(subscribeNothing, isApplePlatform, notApple);
}

/** What a key typed on the chart opens (type-to-search). */
export type TypeToSearchTarget =
  | { kind: "symbol"; text: string }
  | { kind: "interval"; text: string };

/** Input types that take no typed text (their keys can open the searches). */
const NON_TEXT_INPUTS: ReadonlySet<string> = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/** Controls with their own type-ahead or text entry, where typed keys stay. */
const TYPING_WIDGETS =
  'dialog, [role="dialog"], [role="alertdialog"], [role="menu"], [role="menubar"], [role="listbox"], [role="combobox"], [role="grid"], [role="tree"]';

/**
 * Whether a key pressed with focus on `target` stays there: a text field, editable content,
 * or a control with its own type-ahead (`TYPING_WIDGETS`). Single keys without modifiers
 * (type-to-search, the Plus menu row keys) are left to it.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable || target.closest(TYPING_WIDGETS) !== null) {
    return true;
  }
  if (target instanceof HTMLInputElement) {
    return !NON_TEXT_INPUTS.has(target.type);
  }
  return (
    target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
  );
}

function triggers(event: ShortcutKeyEvent, id: ChartShortcutId): boolean {
  return matchingShortcuts(event, "chart", false).some((row) => row.id === id);
}

/**
 * What `event` opens with type-to-search: a letter (any script) the symbol search, a digit
 * or "," the interval menu, each with the typed key; `null` for other keys and modifiers.
 */
export function typeToSearchTarget(
  event: ShortcutKeyEvent
): TypeToSearchTarget | null {
  if (triggers(event, "change_symbol")) {
    return { kind: "symbol", text: event.key };
  }
  if (triggers(event, "change_interval")) {
    return { kind: "interval", text: event.key };
  }
  return null;
}

/**
 * The top toolbar's keys (TradingView's shortcut list, `constants/shortcuts.ts`): Ctrl+K
 * Quick search, "/" Indicators, Alt+A Create alert, Shift+F Fullscreen
 * mode, Ctrl+/ Keyboard shortcuts; with `typeToSearch` a letter opens symbol search and a
 * digit or "," the interval menu. Keys typed in text fields, menus and dialogs stay there.
 */
export function useChartHotkeys({
  enabled,
  typeToSearch,
  onQuickSearch,
  onIndicators,
  onFullscreen,
  onKeyboardShortcuts,
  onCreateAlert,
  onSymbolSearch,
  onIntervalSearch,
}: Options): void {
  const run = (action: () => void) => (event: KeyboardEvent) => {
    event.preventDefault();
    action();
  };

  useChartHotkey(shortcutCombo("quick_search"), run(onQuickSearch), {
    enabled,
  });
  useChartHotkey(shortcutCombo("indicators"), run(onIndicators), { enabled });
  useChartHotkey(shortcutCombo("fullscreen"), run(onFullscreen), { enabled });
  useChartHotkey(
    shortcutCombo("keyboard_shortcuts"),
    run(onKeyboardShortcuts),
    {
      enabled,
    }
  );
  useChartHotkey(
    shortcutCombo("create_alert"),
    run(() => onCreateAlert?.()),
    { enabled: enabled && onCreateAlert !== undefined }
  );

  const onTyped = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      isTypingTarget(event.target)
    ) {
      return;
    }
    const target = typeToSearchTarget(event);
    if (target === null) {
      return;
    }
    switch (target.kind) {
      case "symbol":
        if (onSymbolSearch !== undefined) {
          event.preventDefault();
          onSymbolSearch(target.text);
        }
        return;
      case "interval":
        if (onIntervalSearch !== undefined) {
          event.preventDefault();
          onIntervalSearch(target.text);
        }
        return;
    }
  });

  const typing = enabled && typeToSearch;
  useEffect(() => {
    if (!typing) {
      return;
    }
    const listener = (event: KeyboardEvent) => onTyped(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [typing]);
}
