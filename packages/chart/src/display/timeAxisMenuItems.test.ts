import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import type { TimeZoneOption } from "../navigation/timeZones";
import {
  SESSION_BREAKS_REASON,
  timeAxisMenuItems,
  type TimeAxisMenuActions,
  type TimeAxisMenuState,
} from "./timeAxisMenuItems";

const HOUR = 3600;
const DAY = 86_400;
const WEEK = 7 * DAY;

const ZONES: readonly TimeZoneOption[] = [
  { zone: "Etc/UTC", label: "UTC", offsetMinutes: 0 },
  { zone: "Europe/Kyiv", label: "(UTC+2) Kyiv", offsetMinutes: 120 },
];

const STATE: TimeAxisMenuState = {
  timeframe: HOUR,
  sessionBreaks: false,
  zones: ZONES,
  selectedZone: "Etc/UTC",
};

function recorder(): { ran: string[]; actions: TimeAxisMenuActions } {
  const ran: string[] = [];
  return {
    ran,
    actions: {
      resetTimeScale: () => ran.push("reset"),
      setTimeZone: (zone) => ran.push(`zone ${zone}`),
      setSessionBreaks: (on) => ran.push(`breaks ${String(on)}`),
    },
  };
}

function entry(
  entries: readonly ActionMenuEntry[],
  id: string
): ActionMenuEntry | undefined {
  return entries.find((item) => item.id === id);
}

function sessionBreaks(entries: readonly ActionMenuEntry[]) {
  const row = entry(entries, "session_breaks");
  assert.ok(row !== undefined && row.kind === "checkbox");
  return row;
}

function zoneRows(entries: readonly ActionMenuEntry[]) {
  const row = entry(entries, "time_zone");
  assert.ok(row !== undefined && row.kind === "submenu");
  return row.items;
}

test("Session breaks toggles below 1D", () => {
  const { ran, actions } = recorder();
  const off = sessionBreaks(timeAxisMenuItems(STATE, actions));
  assert.equal(off.disabled, false);
  assert.equal(off.checked, false);
  assert.equal(off.description, undefined);
  off.onCheckedChange(true);

  const on = sessionBreaks(
    timeAxisMenuItems(
      { ...STATE, sessionBreaks: true, timeframe: 4 * HOUR },
      actions
    )
  );
  assert.equal(on.checked, true);
  on.onCheckedChange(false);
  assert.deepEqual(ran, ["breaks true", "breaks false"]);
});

test("Session breaks is disabled on 1D and above, with the reason", () => {
  const { actions } = recorder();
  for (const timeframe of [DAY, WEEK, 30 * DAY]) {
    const row = sessionBreaks(
      timeAxisMenuItems({ ...STATE, timeframe, sessionBreaks: true }, actions)
    );
    assert.equal(row.disabled, true, `timeframe ${timeframe}`);
    // A stored "on" does not show as checked where no break can be drawn.
    assert.equal(row.checked, false);
    assert.equal(row.description, SESSION_BREAKS_REASON);
  }
});

test("Time zone lists the zones, checks the chart's and picks another", () => {
  const { ran, actions } = recorder();
  const rows = zoneRows(timeAxisMenuItems(STATE, actions));
  assert.deepEqual(
    rows.map((row) =>
      row.kind === "radio" ? [row.label, row.checked] : row.kind
    ),
    [
      ["UTC", true],
      ["(UTC+2) Kyiv", false],
    ]
  );
  const kyiv = rows[1];
  assert.ok(kyiv !== undefined && kyiv.kind === "radio");
  kyiv.onSelect();
  assert.deepEqual(ran, ["zone Europe/Kyiv"]);

  // A chart zone none of the rows stands for checks none.
  const noZone = zoneRows(
    timeAxisMenuItems({ ...STATE, selectedZone: null }, actions)
  );
  assert.ok(noZone.every((row) => row.kind === "radio" && !row.checked));
});

test("Reset time scale runs with its shortcut shown", () => {
  const { ran, actions } = recorder();
  const reset = entry(
    timeAxisMenuItems({ ...STATE, resetShortcut: "Ctrl+Alt+Q" }, actions),
    "reset_time_scale"
  );
  assert.ok(reset !== undefined && reset.kind === "action");
  assert.equal(reset.shortcut, "Ctrl+Alt+Q");
  reset.onSelect();
  assert.deepEqual(ran, ["reset"]);
});

test("More settings… is there only when the chart has a Settings dialog", () => {
  const { ran, actions } = recorder();
  const without = timeAxisMenuItems(STATE, actions);
  assert.equal(entry(without, "more_settings"), undefined);
  assert.notEqual(without[without.length - 1]?.kind, "separator");

  const opened: string[] = [];
  const withSettings = timeAxisMenuItems(STATE, {
    ...actions,
    moreSettings: () => opened.push("scales"),
  });
  const row = entry(withSettings, "more_settings");
  assert.ok(row !== undefined && row.kind === "action");
  row.onSelect();
  assert.deepEqual(opened, ["scales"]);
  assert.deepEqual(ran, []);
});
