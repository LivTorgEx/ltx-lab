import { useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Kbd,
  Text,
  type CommandItemCheck,
} from "@livtorgex/ui-kit";

import { searchQuickSearchCommands } from "../constants/chartCommands";

/** One command of Quick search: a menu action of the chart, run when it is chosen. */
export type QuickSearchCommand = {
  /** Unique among the commands. */
  id: string;
  label: string;
  /** Section heading, for example "Chart", "Indicators" or "Drawings". */
  group: string;
  /** The keys as menus show them ("Ctrl+K"); see `shortcutText`. */
  shortcut?: string;
  /** More words the search matches, for example the menu the command comes from. */
  keywords?: readonly string[];
  disabled?: boolean;
  /** Second line, for example why the command is disabled. */
  description?: string;
  /**
   * The row's state as its menu shows it: a check box's or the chosen radio row's check mark,
   * a toggle's switch. Omitted for an action.
   */
  check?: CommandItemCheck;
  run: () => void;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Every command the chart offers right now (built from the menu builders). */
  commands: readonly QuickSearchCommand[];
};

/** The commands by group, groups in the order of their first command. */
function commandGroups(
  commands: readonly QuickSearchCommand[]
): { group: string; commands: QuickSearchCommand[] }[] {
  const groups: { group: string; commands: QuickSearchCommand[] }[] = [];
  for (const command of commands) {
    const group = groups.find((entry) => entry.group === command.group);
    if (group === undefined) {
      groups.push({ group: command.group, commands: [command] });
    } else {
      group.commands.push(command);
    }
  }
  return groups;
}

/**
 * Quick search (main menu, Ctrl+K), as TradingView's: one search field over the chart's
 * tools, functions and settings; choosing a row closes the dialog and runs it. The rows are
 * those `searchQuickSearchCommands` finds for the typed text, best match first. A setting's
 * row shows its state as its menu does (a check mark or a switch); in a group with check
 * marks every row keeps the check column, so the labels line up.
 */
export function QuickSearchDialog({ open, onOpenChange, commands }: Props) {
  const [query, setQuery] = useState("");

  const changeOpen = (next: boolean) => {
    if (!next) {
      setQuery("");
    }
    onOpenChange(next);
  };

  const choose = (command: QuickSearchCommand) => {
    changeOpen(false);
    command.run();
  };

  const groups = commandGroups(searchQuickSearchCommands(commands, query));

  return (
    <CommandDialog
      open={open}
      onOpenChange={changeOpen}
      label="Quick search"
      // The rows are already matched and ordered: the command list neither filters nor sorts.
      shouldFilter={false}
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Search for tools, functions, settings"
      />
      <CommandList>
        <CommandEmpty>No results found</CommandEmpty>
        {groups.map(({ group, commands: rows }) => {
          const checkColumn = rows.some(({ check }) => check?.kind === "check");
          return (
            <CommandGroup key={group} heading={group}>
              {rows.map((command) => (
                <CommandItem
                  key={command.id}
                  value={`${command.label} ${command.id}`}
                  disabled={command.disabled}
                  check={command.check}
                  checkColumn={checkColumn}
                  onSelect={() => choose(command)}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span>{command.label}</span>
                    {command.description === undefined ? null : (
                      <Text as="span" variant="caption" tone="muted">
                        {command.description}
                      </Text>
                    )}
                  </span>
                  {command.shortcut === undefined ? null : (
                    <span className="flex shrink-0 items-center gap-1">
                      {command.shortcut.split("+").map((key, index) => (
                        <Kbd key={`${key}-${index}`}>{key}</Kbd>
                      ))}
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          );
        })}
      </CommandList>
    </CommandDialog>
  );
}
