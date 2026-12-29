// Quick search's commands: the rows of the chart's
// menus, built by the same builders as the menus (the main menu's rows, the chart menu's
// `useChartMenuItems`, the price-axis and time-axis menus, the Display menu, the interval and
// chart type menus, the left toolbar's fly-outs and the snapshot menu), so a menu action is
// reachable from Quick search, on touch too; and the search over them.

import type { ActionMenuEntry, CommandItemCheck } from "@livtorgex/ui-kit";

import type { QuickSearchCommand } from "../components/QuickSearchDialog";
import type { IntervalOption } from "../components/intervalMenuOptions";
import type { ChartTypeMenuRow } from "../display/chartType";
import type { ChartType } from "../types/client/chart";
import { matchRank, searchTerms } from "../utils/textSearch";

/** The rows of one menu for Quick search. */
export type ChartCommandSection = {
  /** The heading of its rows in Quick search ("Chart", "Scales", "Drawings"). */
  group: string;
  /** The menu the rows come from ("Main menu", "Chart menu"); Quick search matches it too. */
  menu: string;
  entries: readonly ActionMenuEntry[];
  /** Ids of rows Quick search leaves out (rows an earlier section has under other ids). */
  exclude?: readonly string[];
  /**
   * A radio row is named "{heading}: {label}" after the heading of its group: the Display
   * menu's choices, whose options alone ("Value", "Left") say nothing. Without it the heading
   * is one of the row's keywords (a fly-out's "LINES").
   */
  qualifyChoices?: boolean;
};

/** The rows that run something when chosen. */
type SelectableEntry = Extract<
  ActionMenuEntry,
  { kind: "action" | "radio" | "checkbox" | "toggle" }
>;

/** What choosing a row does: a check box or toggle flips, as its click does. */
function runOf(entry: SelectableEntry): () => void {
  switch (entry.kind) {
    case "action":
    case "radio":
      return entry.onSelect;
    case "checkbox":
    case "toggle": {
      const { checked, onCheckedChange } = entry;
      return () => onCheckedChange(!checked);
    }
  }
}

/**
 * The row's state as its menu shows it: a check box's or radio row's check mark, a toggle's
 * switch; an action has none.
 */
function checkOf(entry: SelectableEntry): CommandItemCheck | null {
  switch (entry.kind) {
    case "action":
      return null;
    case "checkbox":
    case "radio":
      return { kind: "check", checked: entry.checked };
    case "toggle":
      return { kind: "switch", checked: entry.checked };
  }
}

/** The command of a selectable row; `heading` is the label of its radio group. */
function entryCommand(
  entry: SelectableEntry,
  label: string,
  section: ChartCommandSection,
  path: { ids: readonly string[]; labels: readonly string[] },
  heading: string | null
): QuickSearchCommand {
  const qualified = heading !== null && section.qualifyChoices === true;
  const check = checkOf(entry);
  return {
    id: `${section.menu}:${[...path.ids, entry.id].join("/")}`,
    label: qualified ? `${heading}: ${label}` : label,
    group: section.group,
    keywords: [
      section.menu,
      ...path.labels,
      ...(heading === null || qualified ? [] : [heading]),
    ],
    ...(entry.shortcut === undefined ? {} : { shortcut: entry.shortcut }),
    ...(entry.disabled === true ? { disabled: true } : {}),
    ...(typeof entry.description === "string"
      ? { description: entry.description }
      : {}),
    ...(check === null ? {} : { check }),
    run: runOf(entry),
  };
}

/** The commands of `entries`; `path` holds the ids and labels of the submenus they are in. */
function entryCommands(
  entries: readonly ActionMenuEntry[],
  section: ChartCommandSection,
  path: { ids: readonly string[]; labels: readonly string[] }
): QuickSearchCommand[] {
  const excluded = new Set(section.exclude ?? []);
  const commands: QuickSearchCommand[] = [];
  // The label of the radio rows right after it (the kit's radio group heading); any other row
  // ends the group.
  let heading: string | null = null;
  for (const entry of entries) {
    if (entry.kind !== "label" && excluded.has(entry.id)) {
      heading = entry.kind === "radio" ? heading : null;
      continue;
    }
    switch (entry.kind) {
      case "label":
        heading = typeof entry.label === "string" ? entry.label : null;
        continue;
      case "separator":
        heading = null;
        continue;
      case "submenu":
        heading = null;
        if (entry.disabled !== true && typeof entry.label === "string") {
          commands.push(
            ...entryCommands(entry.items, section, {
              ids: [...path.ids, entry.id],
              labels: [...path.labels, entry.label],
            })
          );
        }
        continue;
      // A link navigates: it is not a chart action.
      case "link":
        heading = null;
        continue;
      case "radio":
        if (typeof entry.label === "string") {
          commands.push(
            entryCommand(entry, entry.label, section, path, heading)
          );
        }
        continue;
      case "action":
      case "checkbox":
      case "toggle":
        heading = null;
        if (typeof entry.label === "string") {
          commands.push(entryCommand(entry, entry.label, section, path, null));
        }
        continue;
    }
  }
  return commands;
}

/**
 * The rows of a menu as Quick search commands: its actions, check boxes, radio and toggle rows
 * and the rows of its submenus (the submenu's label is a keyword). A check box or toggle runs
 * as its click does (it flips); a radio row carries the heading of its group (see
 * `qualifyChoices`); a check box, radio or toggle row carries its state (`check`) as its menu
 * shows it; separators, headings, links, disabled submenus, rows without a text label and the
 * `exclude` rows are left out.
 */
export function menuCommands(
  section: ChartCommandSection
): QuickSearchCommand[] {
  return entryCommands(section.entries, section, { ids: [], labels: [] });
}

/**
 * The chart type menu's rows as Quick search commands: the chart's type checked, as in the
 * menu; a disabled type shows its reason.
 */
export function chartTypeCommands(
  rows: readonly ChartTypeMenuRow[],
  onPick: (chartType: ChartType) => void
): QuickSearchCommand[] {
  return rows.map(({ chartType, label, checked, disabledReason }) => ({
    id: `chart_type_${chartType}`,
    label,
    group: "Chart type",
    keywords: ["Chart type"],
    ...(disabledReason === null
      ? {}
      : { disabled: true, description: disabledReason }),
    check: { kind: "check", checked },
    run: () => onPick(chartType),
  }));
}

/**
 * The interval menu's intervals (`intervalMenu`) as Quick search commands: the long label
 * ("1 hour"), found by the chip label ("1h") too; the chart's interval (`current`, its menu
 * value) checked, as the menu marks it; an interval the Simulation rejects shows its reason.
 */
export function intervalCommands(
  options: readonly IntervalOption[],
  current: string,
  onPick: (value: string) => void
): QuickSearchCommand[] {
  return options.map(
    ({ value, label, menuLabel, disabled, disabledReason }) => ({
      id: `interval_${value}`,
      label: menuLabel ?? label,
      group: "Interval",
      keywords: ["Interval", label],
      ...(disabled === true ? { disabled: true } : {}),
      ...(disabledReason === undefined ? {} : { description: disabledReason }),
      check: { kind: "check", checked: value === current },
      run: () => onPick(value),
    })
  );
}

/**
 * Quick search's commands: the menus' rows in order, then `more`. A row with the label of an
 * earlier row of its group is left out: the same action in two menus of one group shows once,
 * the earlier menu's (Settings… of the main menu and the chart menu, More settings… of the
 * price and the time axis).
 */
export function chartCommands(
  sections: readonly ChartCommandSection[],
  more: readonly QuickSearchCommand[] = []
): QuickSearchCommand[] {
  const seen = new Set<string>();
  return [...sections.flatMap(menuCommands), ...more].filter((command) => {
    const key = `${command.group}\n${command.label}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/** The rank of a command found only through its group or keywords: after every label match. */
const KEYWORD_MATCH_RANK = 3;

/**
 * The commands Quick search lists for its search `query`: every command while nothing is
 * typed; otherwise the commands whose label, group or keywords (the menu, its submenus, a
 * radio group's heading, an interval's chip label) hold every typed word, in any case. A word
 * matches only as typed (no letters scattered over the text) and the ids are not searched. The
 * best matches come first, so the first (selected) row, the one Enter runs, is the best one:
 * labels that start with the typed text, then labels with a word that starts with it, then the
 * other labels that hold every word, then the commands found through their group or keywords;
 * each part keeps the order of `commands`.
 */
export function searchQuickSearchCommands(
  commands: readonly QuickSearchCommand[],
  query: string
): readonly QuickSearchCommand[] {
  const terms = searchTerms(query);
  if (terms.length === 0) {
    return commands;
  }
  const typed = terms.join(" ");
  return commands
    .map((command) => ({
      command,
      label: command.label.toLowerCase(),
      text: [command.label, command.group, ...(command.keywords ?? [])]
        .join(" ")
        .toLowerCase(),
    }))
    .filter(({ text }) => terms.every((term) => text.includes(term)))
    .map(({ command, label }) => ({
      command,
      rank: terms.every((term) => label.includes(term))
        ? matchRank(label, typed)
        : KEYWORD_MATCH_RANK,
    }))
    .sort((left, right) => left.rank - right.rank)
    .map(({ command }) => command);
}
