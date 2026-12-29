import { useCallback, useMemo, useState, type ReactNode } from "react";

import {
  DisplayItemsContext,
  DisplayItemsRegistrationContext,
  type DisplayItems,
  type DisplayItemsRegistration,
} from "./displayItemsContext";
import {
  EMPTY_DISPLAY_REGISTRY,
  registerDisplayItem,
  unregisterDisplayItem,
  type DisplayItemId,
  type DisplayItemState,
  type DisplayRegistry,
} from "./displayItems";

type Props = {
  children: ReactNode;
};

/** The Display rows of one chart: each mounted layer registers the row it draws. */
export function DisplayItemsProvider({ children }: Props) {
  const [registry, setRegistry] = useState<DisplayRegistry>(
    EMPTY_DISPLAY_REGISTRY
  );

  const register = useCallback(
    (id: DisplayItemId, key: string, state: DisplayItemState) =>
      setRegistry((current) => registerDisplayItem(current, id, key, state)),
    []
  );
  const unregister = useCallback(
    (id: DisplayItemId, key: string) =>
      setRegistry((current) => unregisterDisplayItem(current, id, key)),
    []
  );

  const registration = useMemo<DisplayItemsRegistration>(
    () => ({ register, unregister }),
    [register, unregister]
  );
  const items = useMemo<DisplayItems>(
    () => ({ registry, register, unregister }),
    [registry, register, unregister]
  );

  return (
    <DisplayItemsRegistrationContext.Provider value={registration}>
      <DisplayItemsContext.Provider value={items}>
        {children}
      </DisplayItemsContext.Provider>
    </DisplayItemsRegistrationContext.Provider>
  );
}
