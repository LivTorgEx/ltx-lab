import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CHART_SHORTCUTS,
  matchesShortcutText,
  matchingShortcuts,
  resolveShortcut,
  shortcutKeysText,
  shortcutText,
  type ShortcutKeyEvent,
} from "./shortcuts";

const KEY_VALUES: Readonly<Partial<Record<string, string>>> = {
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  delete: "Delete",
  backspace: "Backspace",
  tab: "Tab",
};

/** The key event a user presses for `combo` on a US layout. */
function press(combo: string, apple: boolean): ShortcutKeyEvent {
  const parts = combo.split("+");
  const name = parts.pop() ?? "";
  const mod = parts.includes("mod");
  const shift = parts.includes("shift");
  const key =
    KEY_VALUES[name] ??
    (shift && /^[a-z]$/.test(name) ? name.toUpperCase() : name);
  return {
    key,
    code: /^[a-z]$/.test(name) ? `Key${name.toUpperCase()}` : "",
    ctrlKey: mod && !apple,
    metaKey: mod && apple,
    altKey: parts.includes("alt"),
    shiftKey: shift,
  };
}

function key(
  value: string,
  modifiers: Partial<Omit<ShortcutKeyEvent, "key" | "code">> = {},
  code = ""
): ShortcutKeyEvent {
  return {
    key: value,
    code,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...modifiers,
  };
}

test("every key combo of the table triggers exactly one shortcut in its scope", () => {
  for (const apple of [false, true]) {
    for (const row of CHART_SHORTCUTS) {
      for (const keys of row.keys) {
        if (keys.kind !== "combo") {
          continue;
        }
        const matches = matchingShortcuts(
          press(keys.combo, apple),
          row.scope,
          apple
        );
        assert.deepEqual(
          matches.map((match) => match.id),
          [row.id],
          `${keys.combo} (apple: ${apple})`
        );
      }
    }
  }
});

test("letters open symbol search and digits or a comma the interval dialog", () => {
  assert.equal(
    resolveShortcut(key("b"), ["chart"], false)?.id,
    "change_symbol"
  );
  assert.equal(
    resolveShortcut(key("б"), ["chart"], false)?.id,
    "change_symbol"
  );
  assert.equal(
    resolveShortcut(key("5"), ["chart"], false)?.id,
    "change_interval"
  );
  assert.equal(
    resolveShortcut(key(","), ["chart"], false)?.id,
    "change_interval"
  );
  assert.equal(
    resolveShortcut(key("F", { shiftKey: true }), ["chart"], false)?.id,
    "fullscreen"
  );
  assert.equal(
    resolveShortcut(key("b", { ctrlKey: true }), ["chart"], false),
    null
  );
});

test("the scope with the highest precedence decides", () => {
  const arrow = key("ArrowLeft");

  assert.equal(resolveShortcut(arrow, ["chart"], false)?.id, "move_bar_left");
  assert.equal(
    resolveShortcut(arrow, ["selection", "chart"], false)?.id,
    "move_selection"
  );

  const shiftRight = key("ArrowRight", { shiftKey: true });
  assert.equal(resolveShortcut(shiftRight, ["chart"], false), null);
  assert.equal(
    resolveShortcut(shiftRight, ["replay", "chart"], false)?.id,
    "replay_step"
  );
});

test("mod is Cmd on Apple platforms and Ctrl elsewhere", () => {
  const ctrlK = key("k", { ctrlKey: true });
  const cmdK = key("k", { metaKey: true });

  assert.equal(resolveShortcut(ctrlK, ["chart"], false)?.id, "quick_search");
  assert.equal(resolveShortcut(cmdK, ["chart"], false), null);
  assert.equal(resolveShortcut(cmdK, ["chart"], true)?.id, "quick_search");
});

test("letter shortcuts work by physical key on other layouts", () => {
  // Alt+T on a Cyrillic layout types "е"; on Apple, Option+T types "†".
  assert.equal(
    resolveShortcut(key("е", { altKey: true }, "KeyT"), ["chart"], false)?.id,
    "trend_line"
  );
  assert.equal(
    resolveShortcut(key("†", { altKey: true }, "KeyT"), ["chart"], true)?.id,
    "trend_line"
  );
});

test("menu texts name the keys of the platform", () => {
  assert.equal(shortcutText("download_image", false), "Ctrl+Alt+S");
  assert.equal(shortcutText("download_image", true), "⌘+⌥+S");
  assert.equal(shortcutText("first_bar", false), "Alt+Shift+Left");
  assert.equal(shortcutText("keyboard_shortcuts", false), "Ctrl+/");
  assert.equal(shortcutText("measure", false), undefined);
  assert.equal(
    shortcutKeysText(
      { kind: "gesture", modifiers: ["shift"], gesture: "scroll" },
      false
    ),
    "Shift+Scroll"
  );
});

test("a menu row's key text matches the key it names, with exact modifiers", () => {
  // The texts the chart writes for its own combos read back as those combos.
  for (const apple of [false, true]) {
    for (const row of CHART_SHORTCUTS) {
      for (const keys of row.keys) {
        if (keys.kind === "combo") {
          const text = shortcutKeysText(keys, apple);
          assert.equal(
            matchesShortcutText(press(keys.combo, apple), text, apple),
            true,
            `${row.id} ${text}`
          );
        }
      }
    }
  }
  // A single letter and Shift with a letter (the trade page's order keys).
  assert.equal(matchesShortcutText(key("l"), "L", false), true);
  assert.equal(matchesShortcutText(key("L"), "L", false), true);
  assert.equal(
    matchesShortcutText(key("L", { shiftKey: true }), "L", false),
    false
  );
  assert.equal(matchesShortcutText(key("c"), "Shift+C", false), false);
  assert.equal(
    matchesShortcutText(key("C", { shiftKey: true }), "Shift+C", false),
    true
  );
  assert.equal(
    matchesShortcutText(key("c", { altKey: true }), "C", false),
    false
  );
  assert.equal(
    matchesShortcutText(key("c", { ctrlKey: true }), "C", false),
    false
  );
  // A non-Latin layout: the physical key.
  assert.equal(matchesShortcutText(key("д", {}, "KeyL"), "L", false), true);
  // Another key, or a text the chart does not write, is no match.
  assert.equal(matchesShortcutText(key("m"), "L", false), false);
  assert.equal(matchesShortcutText(key("l"), "Hyper+L", false), false);
  assert.equal(matchesShortcutText(key("l"), "", false), false);
});
