import type { LucideIcon } from "lucide-react";

import type { JsonObject, JsonValue } from "../types/client/json";

/** The drawings that are not stored. Today: the Simulation forecast path. */
export type TransientDrawingKind = "forecast";

/** The context-menu rows a transient drawing offers. */
export type TransientDrawingMenuItem = "settings" | "remove";

/**
 * A row or button of the drawing's owner (the forecast path's Continue drawing, Add point,
 * Remove point): its label, icon and action, disabled with the reason while it cannot run.
 */
export type TransientDrawingAction = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Why it cannot run now; `null` when it can. */
  disabledReason: string | null;
  onSelect: () => void;
};

/** Where a touch long press is held: a pixel of the pane `paneId`'s drawing area. */
export type TransientDrawingPress = { paneId: string; x: number; y: number };

/**
 * A drawing that is not stored, registered by its owner (the Simulation registers its forecast
 * path). It can be selected, and its floating toolbar and Settings dialog (Inputs tab only)
 * show `fields` through the field table of its `kind` (`drawings/settings/`); an edit goes to
 * `onFieldChange`. Delete / Backspace / wheel click and Remove call `onRemove`. The owner may
 * add its own rows to the right-click menu (`menuActions`) and buttons to the floating toolbar
 * (`toolbarActions`), and may open that menu with a touch long press (`takesLongPress`).
 * Clone, Copy, Paste, Template, Sync, Lock, Hide, Visual order, Visibility on intervals, undo,
 * Hide options, Lock options and Remove objects never touch it.
 */
export type TransientDrawingRegistration = {
  /** Id of the drawing's overlay. */
  id: string;
  kind: TransientDrawingKind;
  /** Title of its floating toolbar and Settings dialog. */
  label: string;
  /** Field values by field key. */
  fields: JsonObject;
  onFieldChange: (key: string, value: JsonValue) => void;
  onRemove: () => void;
  menuItems: readonly TransientDrawingMenuItem[];
  /**
   * The owner's rows of the right-click menu, between Settings… and Remove. Read when the menu
   * opens, so they can depend on where the drawing was right-clicked.
   */
  menuActions?: () => readonly TransientDrawingAction[];
  /** The owner's buttons of the floating toolbar, after its fields. */
  toolbarActions?: readonly TransientDrawingAction[];
  /**
   * A touch long press held still at `press`: `true` when it is on the drawing, which then
   * keeps what was pressed for its menu rows. The chart then selects the drawing and opens its
   * right-click menu instead of the crosshair. Without it a long press keeps the crosshair.
   */
  takesLongPress?: (press: TransientDrawingPress) => boolean;
  undoable: false;
};

/** The transient drawings of one chart. */
export type TransientDrawingRegistry = {
  /** Adds the drawing, or replaces the one with the same id; returns its unregister call. */
  register: (registration: TransientDrawingRegistration) => () => void;
  get: (id: string) => TransientDrawingRegistration | null;
  list: () => readonly TransientDrawingRegistration[];
  subscribe: (listener: () => void) => () => void;
};

export function createTransientDrawingRegistry(): TransientDrawingRegistry {
  let registrations: readonly TransientDrawingRegistration[] = [];
  const listeners = new Set<() => void>();
  const publish = (next: readonly TransientDrawingRegistration[]) => {
    registrations = next;
    listeners.forEach((listener) => listener());
  };

  return {
    register: (registration) => {
      const index = registrations.findIndex(({ id }) => id === registration.id);
      publish(
        index === -1
          ? [...registrations, registration]
          : registrations.map((entry, at) =>
              at === index ? registration : entry
            )
      );
      return () => {
        // Only the registration it returned: a later one with the same id stays.
        if (registrations.includes(registration)) {
          publish(registrations.filter((entry) => entry !== registration));
        }
      };
    },
    get: (id) => registrations.find((entry) => entry.id === id) ?? null,
    list: () => registrations,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * The context-menu rows of a transient drawing, in TradingView's order (Settings…, Remove):
 * only the rows it registered.
 */
export function transientMenuItems(
  registration: Pick<TransientDrawingRegistration, "menuItems">
): TransientDrawingMenuItem[] {
  const order: readonly TransientDrawingMenuItem[] = ["settings", "remove"];
  return order.filter((item) => registration.menuItems.includes(item));
}
