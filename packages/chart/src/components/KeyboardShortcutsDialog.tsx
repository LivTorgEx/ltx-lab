import { Fragment, memo, useState } from "react";
import {
  DescriptionList,
  Dialog,
  Kbd,
  Text,
  TextField,
  type DescriptionListItem,
} from "@livtorgex/ui-kit";

import {
  CHART_SHORTCUTS,
  shortcutKeysText,
  type ChartShortcut,
  type ChartShortcutId,
  type ShortcutGroup,
} from "../constants/shortcuts";
import type { KLineChartTradingShortcut } from "../types/client/dataAdapter";
import { useApplePlatform } from "./useChartHotkeys";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Shortcuts that do nothing on this chart (type-to-search off); the dialog leaves them out. */
  unavailable: readonly ChartShortcutId[];
  /** The consumer's trading keys, listed first under Trading; no Trading section without them. */
  trading?: readonly KLineChartTradingShortcut[];
};

/** A row of the dialog: what it does and its key texts ("Ctrl+K", "Shift+Scroll"). */
type ShortcutRow = { id: string; label: string; keys: readonly string[] };

/** A section of the dialog: its heading and rows. */
type ShortcutSection = { id: string; label: string; rows: ShortcutRow[] };

/** Section headings of the shortcut groups, as TradingView names them. */
const GROUP_LABELS: Readonly<Record<ShortcutGroup, string>> = {
  chart: "Chart",
  drawings: "Indicators and drawings",
};

const GROUP_ORDER: readonly ShortcutGroup[] = ["chart", "drawings"];

/** The key texts of a shortcut ("Ctrl+K", "Shift+Scroll", "Any letter key"). */
function keyTexts(shortcut: ChartShortcut, apple: boolean): string[] {
  return shortcut.keys.map((keys) => shortcutKeysText(keys, apple));
}

/** Whether every typed term is part of the row's name or keys. */
function matches(row: ShortcutRow, terms: readonly string[]): boolean {
  const text = [row.label, ...row.keys].join(" ").toLowerCase();
  return terms.every((term) => text.includes(term));
}

/**
 * The Keyboard shortcuts dialog (main menu, Ctrl+/): the consumer's `trading` keys under
 * Trading, then the chart shortcuts of `constants/shortcuts.ts` that work on this chart (all
 * but `unavailable`) under Chart and Indicators and drawings, with a "Find shortcut" search
 * over the names and keys. Memoized: a toolbar render with the same props leaves it out.
 */
export const KeyboardShortcutsDialog = memo(function KeyboardShortcutsDialog({
  open,
  onOpenChange,
  unavailable,
  trading = [],
}: Props) {
  const apple = useApplePlatform();
  const [query, setQuery] = useState("");
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);

  const changeOpen = (next: boolean) => {
    if (!next) {
      setQuery("");
    }
    onOpenChange(next);
  };

  const tradingSection: ShortcutSection = {
    id: "trading",
    label: "Trading",
    rows: trading.map((shortcut) => ({
      id: shortcut.id,
      label: shortcut.label,
      keys: [shortcut.keys],
    })),
  };
  const chartSections = GROUP_ORDER.map(
    (group): ShortcutSection => ({
      id: group,
      label: GROUP_LABELS[group],
      rows: CHART_SHORTCUTS.filter(
        (shortcut) =>
          shortcut.group === group && !unavailable.includes(shortcut.id)
      ).map((shortcut) => ({
        id: shortcut.id,
        label: shortcut.label,
        keys: keyTexts(shortcut, apple),
      })),
    })
  );
  const sections = [tradingSection, ...chartSections]
    .map((section) => ({
      ...section,
      rows: section.rows.filter((row) => matches(row, terms)),
    }))
    .filter((section) => section.rows.length > 0);

  return (
    <Dialog
      open={open}
      onOpenChange={changeOpen}
      title="Keyboard shortcuts"
      size="lg"
      // One height whatever "Find shortcut" leaves in the list, so the dialog neither shrinks
      // nor re-centres while the user types; its content scrolls inside it.
      height="fixed"
      fullScreen="auto"
      // The body is the scroll container and overflows only while the list is long: its
      // scrollbar's width stays reserved, so "Find shortcut" and the rows keep their width when
      // a filter leaves a short list (an app without a global stable gutter included).
      contentClassName="[scrollbar-gutter:stable]"
      restoreFocus
    >
      <div className="flex flex-col gap-4">
        <TextField
          type="search"
          aria-label="Find shortcut"
          placeholder="Find shortcut"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {sections.length === 0 ? (
          <Text variant="body-sm" tone="muted">
            No shortcuts found
          </Text>
        ) : (
          sections.map((section) => (
            <section key={section.id} className="flex flex-col gap-2">
              <Text as="h3" variant="label" tone="muted">
                {section.label}
              </Text>
              <DescriptionList
                items={section.rows.map(
                  (row): DescriptionListItem => ({
                    id: row.id,
                    term: row.label,
                    description: (
                      <span className="flex flex-wrap items-center gap-1">
                        {row.keys.map((text, index) => (
                          <Fragment key={`${text}-${index}`}>
                            {index > 0 ? (
                              <Text as="span" variant="caption" tone="muted">
                                or
                              </Text>
                            ) : null}
                            {text.split("+").map((key, keyIndex) => (
                              <Kbd key={`${key}-${keyIndex}`}>{key}</Kbd>
                            ))}
                          </Fragment>
                        ))}
                      </span>
                    ),
                  })
                )}
                layout="inline"
                density="compact"
              />
            </section>
          ))
        )}
      </div>
    </Dialog>
  );
});
