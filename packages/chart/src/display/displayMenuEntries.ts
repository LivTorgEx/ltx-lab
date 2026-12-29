import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import type { ChartSettings } from "../types/client/chart";
import {
  DISPLAY_SECTIONS,
  type DisplayChoiceRowOption,
  type DisplayRow,
} from "./displayItems";

/** A change of the stored settings: what to write, read from the stored settings. */
export type DisplaySettingsWrite = (
  stored: ChartSettings
) => Partial<ChartSettings>;

function choiceDescription(
  option: DisplayChoiceRowOption,
  checked: boolean,
  rowReason: string | null
): string | undefined {
  if (option.disabledReason !== null) {
    return option.disabledReason;
  }
  // A disabled row says why once, under its chosen option.
  return rowReason !== null && checked ? rowReason : undefined;
}

function rowEntries(
  row: DisplayRow,
  onWrite: (write: DisplaySettingsWrite) => void
): ActionMenuEntry[] {
  switch (row.kind) {
    case "toggle": {
      const { item } = row;
      return [
        {
          kind: "checkbox",
          id: item.id,
          label: item.label,
          checked: row.checked,
          disabled: row.disabledReason !== null,
          description: row.disabledReason ?? undefined,
          keepOpen: true,
          onCheckedChange: (checked) =>
            onWrite((stored) => item.write(stored, checked)),
        },
      ];
    }
    case "choice": {
      const { item } = row;
      return [
        { kind: "label", id: `${item.id}-label`, label: item.label },
        ...row.options.map((option): ActionMenuEntry => {
          const checked = option.value === row.value;
          return {
            kind: "radio",
            id: `${item.id}-${option.value}`,
            label: option.label,
            checked,
            disabled:
              row.disabledReason !== null || option.disabledReason !== null,
            description: choiceDescription(option, checked, row.disabledReason),
            keepOpen: true,
            onSelect: () => onWrite(option.write),
          };
        }),
      ];
    }
  }
}

/**
 * The Display menu's entries for `rows` (`displayRows`): each section that has rows under its
 * heading, sections apart by a separator; a toggle row as a checkbox and a choice row as its
 * label over a radio group. Every row keeps the menu open. A disabled row or choice says why
 * under it. Choosing a row hands its change of the stored settings to `onWrite`.
 */
export function displayMenuEntries(
  rows: readonly DisplayRow[],
  onWrite: (write: DisplaySettingsWrite) => void
): ActionMenuEntry[] {
  const entries: ActionMenuEntry[] = [];
  for (const section of DISPLAY_SECTIONS) {
    const sectionRows = rows.filter((row) => row.item.section === section.id);
    if (sectionRows.length === 0) {
      continue;
    }
    if (entries.length > 0) {
      entries.push({ kind: "separator", id: `${section.id}-separator` });
    }
    entries.push({ kind: "label", id: section.id, label: section.label });
    sectionRows.forEach((row) => entries.push(...rowEntries(row, onWrite)));
  }
  return entries;
}
