import { memo, useMemo, useState } from "react";
import { CirclePlus, X } from "lucide-react";
import { Button, Icon, SymbolPicker, Text } from "@livtorgex/ui-kit";

import { useChartSettings } from "../context/chartSettings";
import { useSymbolKey } from "../context/symbolKey";
import { sharedDrawingStorageArea } from "../drawings/browserDrawingStorage";
import { useSymbolsAll } from "../hooks/api/symbolHooks";
import type {
  KLineChartSymbolFavorites,
  SymbolType,
} from "../types/client/symbol";
import { MAX_CHART_COMPARES } from "./compareSettings";
import { compareDialogOptions, comparePickerLabeler } from "./compareSymbols";
import {
  readRecentCompareSymbols,
  rememberCompareSymbol,
} from "./recentCompareSymbols";
import { useCompareChange } from "./useCompareChange";

type Props = {
  /** Settings name of the chart (`chartSettingName`); the compare list is stored there. */
  name: string;
  /** The app's favourite markets (`KLineChart` `symbolFavorites`); without it no stars. */
  favorites?: KLineChartSymbolFavorites;
};

const NO_SYMBOLS: readonly SymbolType[] = [];
const NO_KEYS: readonly string[] = [];

/**
 * "Compare or add symbol" (top toolbar, the circle-plus icon button at every width):
 * our own token selection, the kit `SymbolPicker` in its market-picker popover (user,
 * 2026-12-24: the Compare symbol picker reuses our token selection component and style). It
 * has the provider pane with counts, the search, the type tabs, and with the app's
 * `favorites` the stars and a Favorites tab with the recent compares. A row click adds the
 * symbol on the same % scale; its legend row changes the mode later. The
 * popover stays open; "Added symbols" lists the compares with remove. At most
 * `MAX_CHART_COMPARES` symbols; every add and remove is one undo entry. Memoized: a toolbar
 * render with the same props leaves it out.
 */
export const CompareDialog = memo(function CompareDialog({
  name,
  favorites,
}: Props) {
  const { compare } = useChartSettings();
  const chartSymbolKey = useSymbolKey();
  const { data: symbols = NO_SYMBOLS } = useSymbolsAll();
  const change = useCompareChange(name);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [recents, setRecents] = useState<readonly string[]>(NO_KEYS);
  const added = useMemo(() => compare.map((item) => item.symbolKey), [compare]);
  const full = added.length >= MAX_CHART_COMPARES;
  const options = useMemo(
    () =>
      compareDialogOptions(symbols, chartSymbolKey, added, MAX_CHART_COMPARES),
    [added, chartSymbolKey, symbols]
  );
  const symbolsByKey = useMemo(
    () => new Map(symbols.map((symbol) => [symbol.symbol_key, symbol])),
    [symbols]
  );
  // "Added symbols" names each compare as its picker row does.
  const pickerLabel = useMemo(() => comparePickerLabeler(symbols), [symbols]);

  const changeOpen = (next: boolean) => {
    if (next) {
      setRecents(readRecentCompareSymbols(sharedDrawingStorageArea()));
    }
    setOpen(next);
  };

  const add = (symbolKey: string) => {
    if (change({ kind: "add", symbolKey, mode: "same_percent" })) {
      setRecents(rememberCompareSymbol(sharedDrawingStorageArea(), symbolKey));
    }
  };

  const accessory =
    compare.length === 0 ? undefined : (
      <div className="flex flex-col gap-1">
        <Text as="p" variant="caption" tone="muted">
          {full
            ? `Added symbols (at most ${MAX_CHART_COMPARES})`
            : "Added symbols"}
        </Text>
        {compare.map(({ symbolKey }) => {
          const label = pickerLabel(symbolsByKey.get(symbolKey), symbolKey);
          return (
            <div
              key={symbolKey}
              className="flex min-w-0 items-center justify-between gap-2"
            >
              <Text as="span" variant="body-sm" truncate>
                {label}
              </Text>
              <Button
                type="button"
                variant="icon-ghost"
                size="xs"
                aria-label={`Remove ${label}`}
                onClick={() => change({ kind: "remove", symbolKey })}
              >
                <Icon icon={X} size="sm" tone="current" />
              </Button>
            </div>
          );
        })}
      </div>
    );

  return (
    <SymbolPicker
      size="sm"
      label=""
      ariaLabel="Compare or add symbol"
      triggerIcon={CirclePlus}
      multiple
      emptyMeansAll={false}
      value={NO_KEYS}
      onChange={(values) => {
        const picked = values[values.length - 1];
        if (picked !== undefined) {
          add(picked);
        }
      }}
      options={options}
      open={open}
      onOpenChange={changeOpen}
      query={query}
      onQueryChange={setQuery}
      recentValues={recents}
      favoriteValues={favorites?.values}
      onToggleFavorite={favorites?.onToggle}
      accessory={accessory}
    />
  );
});
