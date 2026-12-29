import { createContext, useContext, useEffect, useId } from "react";

import type { ChartSettings } from "../types/client/chart";
import {
  displayRows,
  type DisplayItemId,
  type DisplayItemState,
  type DisplayRegistry,
  type DisplayRow,
} from "./displayItems";

/** The Display rows the mounted layers of one chart registered (`DisplayItemsProvider`). */
export type DisplayItems = {
  registry: DisplayRegistry;
  register: (id: DisplayItemId, key: string, state: DisplayItemState) => void;
  unregister: (id: DisplayItemId, key: string) => void;
};

/** `null` outside a `DisplayItemsProvider`: every row is shown and registering does nothing. */
export const DisplayItemsContext = createContext<DisplayItems | null>(null);

/** `register` and `unregister` of one chart's Display rows; the same functions for its life. */
export type DisplayItemsRegistration = Pick<
  DisplayItems,
  "register" | "unregister"
>;

/**
 * The same `register` and `unregister` without the registry: a layer that only registers its row
 * does not render again each time another layer registers or removes one. `null` outside a
 * `DisplayItemsProvider`.
 */
export const DisplayItemsRegistrationContext =
  createContext<DisplayItemsRegistration | null>(null);

const NO_DISABLED_OPTIONS: DisplayItemState["disabledOptions"] = [];

/**
 * Shows the Display row `id` while the calling layer is mounted. `disabledReason` disables the
 * row ("Paused during replay"); `disabledOptions` disables single choices of a choice row.
 */
export function useDisplayItem(
  id: DisplayItemId,
  disabledReason: string | null = null,
  disabledOptions: DisplayItemState["disabledOptions"] = NO_DISABLED_OPTIONS
): void {
  const registration = useContext(DisplayItemsRegistrationContext);
  const key = useId();
  const register = registration?.register;
  const unregister = registration?.unregister;

  // Registering an equal state again keeps the registry, so a new `disabledOptions` array on
  // every render does not render the chart again.
  useEffect(() => {
    register?.(id, key, { disabledReason, disabledOptions });
  }, [register, id, key, disabledReason, disabledOptions]);
  useEffect(() => {
    if (unregister === undefined) {
      return;
    }
    return () => unregister(id, key);
  }, [unregister, id, key]);
}

/** The Display menu rows of the chart for `settings`; every row outside a provider. */
export function useDisplayRows(settings: ChartSettings): DisplayRow[] {
  const items = useContext(DisplayItemsContext);
  return displayRows(items?.registry ?? null, settings);
}
