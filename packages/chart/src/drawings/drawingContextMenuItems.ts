import { createElement, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Clock,
  Copy,
  CopyPlus,
  EyeOff,
  Layers,
  LayoutTemplate,
  Link2,
  Lock,
  LockOpen,
  Settings,
  Trash2,
} from "lucide-react";
import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import {
  chartShortcut,
  shortcutKeysText,
  shortcutText,
} from "../constants/shortcuts";
import type { IntervalVisibility } from "../types/client/chart";
import type { DrawingOrder } from "./drawingController";
import { DRAWING_DEFAULTS } from "./drawingDefaults";
import { decodeIntervalVisibility } from "./drawingSettings";
import type { DrawingSession } from "./drawingSessionContext";
import {
  DRAWING_SYNC_CHOICES,
  DRAWING_SYNC_LABELS,
  drawingSyncChoice,
  type DrawingSyncChoice,
} from "./drawingSync";
import { applyDrawingTemplate } from "./drawingTemplates";
import {
  INTERVAL_VISIBILITY_PRESET_LABELS,
  intervalVisibilityPreset,
  type IntervalVisibilityPreset,
  type VisibilityInterval,
} from "./intervalVisibility";
import { drawingTemplate } from "./serialize";
import {
  transientMenuItems,
  type TransientDrawingRegistration,
} from "./transientDrawings";
import type { ChartDrawingTemplate, Drawing } from "./types";

/** The drawings a context menu (or the floating toolbar's More) is for. */
export type DrawingMenuTarget =
  | { kind: "stored"; drawings: readonly Drawing[] }
  | {
      kind: "transient";
      registration: Pick<TransientDrawingRegistration, "menuItems">;
    };

/** What the menu shows besides the drawings. */
export type DrawingMenuState = {
  /** The chart is in a multi-chart layout: Sync ›. */
  syncAvailable: boolean;
  /** The chart's interval for the Visibility on intervals presets; `null`: All intervals only. */
  interval: VisibilityInterval | null;
  /** The saved templates of the drawing's tool (Template › of one drawing). */
  templates: readonly ChartDrawingTemplate[];
  /** Apple key names in the shortcuts. */
  apple: boolean;
};

/** What the rows do. A transient drawing uses `settings` and `remove` only. */
export type DrawingMenuActions = {
  settings: () => void;
  clone: () => void;
  copy: () => void;
  reorder: (order: DrawingOrder) => void;
  setIntervalVisibility: (visibility: IntervalVisibility) => void;
  /** Opens the template name dialog. */
  saveTemplateAs: () => void;
  /** Applies a saved template's style; `null` is the default style. */
  applyTemplate: (template: ChartDrawingTemplate | null) => void;
  setSync: (choice: DrawingSyncChoice) => void;
  hide: () => void;
  setLocked: (locked: boolean) => void;
  remove: () => void;
};

/** What the Template menu's rows do. */
export type DrawingTemplateActions = Pick<
  DrawingMenuActions,
  "saveTemplateAs" | "applyTemplate"
> & {
  /** Removes a saved template (the floating toolbar's Template menu); none in the context menu. */
  removeTemplate?: (template: ChartDrawingTemplate) => void;
};

function icon(Icon: LucideIcon): ReactNode {
  return createElement(Icon, { className: "h-4 w-4", "aria-hidden": true });
}

/** "Visual order" submenu rows in TradingView's order (TradingView docs; partly unverified). */
const ORDER_ROWS: readonly { order: DrawingOrder; label: string }[] = [
  { order: "front", label: "Bring to front" },
  { order: "forward", label: "Bring forward" },
  { order: "backward", label: "Send backward" },
  { order: "back", label: "Send to back" },
];

const PRESETS: readonly IntervalVisibilityPreset[] = [
  "current_and_above",
  "current_and_below",
  "current_only",
  "all",
];

/**
 * Which preset gets the check mark when several give the drawing's intervals (on 1m,
 * "Current interval and above" is every interval and "Current interval and below" is 1m
 * only). The row that names the set exactly wins, so the radio group checks one row.
 */
const CHECK_ORDER: readonly IntervalVisibilityPreset[] = [
  "all",
  "current_only",
  "current_and_above",
  "current_and_below",
];

function sameVisibility(
  left: IntervalVisibility,
  right: IntervalVisibility
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * The rows of the Template menu: Save drawing template as…, Apply default drawing template,
 * the saved templates, and (with `removeTemplate`) Remove template ›.
 */
export function drawingTemplateItems(
  templates: readonly ChartDrawingTemplate[],
  actions: DrawingTemplateActions
): ActionMenuEntry[] {
  const items: ActionMenuEntry[] = [
    {
      kind: "action",
      id: "template_save_as",
      label: "Save drawing template as…",
      onSelect: actions.saveTemplateAs,
    },
    {
      kind: "action",
      id: "template_default",
      label: "Apply default drawing template",
      onSelect: () => actions.applyTemplate(null),
    },
  ];
  if (templates.length === 0) {
    return items;
  }
  items.push(
    { kind: "separator", id: "template_saved_separator" },
    ...templates.map(
      (template): ActionMenuEntry => ({
        kind: "action",
        id: `template_${template.id}`,
        label: template.name,
        onSelect: () => actions.applyTemplate(template),
      })
    )
  );
  const { removeTemplate } = actions;
  if (removeTemplate !== undefined) {
    items.push(
      { kind: "separator", id: "template_remove_separator" },
      {
        kind: "submenu",
        id: "template_remove",
        label: "Remove template",
        items: templates.map(
          (template): ActionMenuEntry => ({
            kind: "action",
            id: `template_remove_${template.id}`,
            label: template.name,
            tone: "danger",
            onSelect: () => removeTemplate(template),
          })
        ),
      }
    );
  }
  return items;
}

/**
 * The drawing context menu (right-click on a drawing, and the floating toolbar's More):
 * Settings…, Clone, Copy, Visual order ›, Visibility on intervals ›, Template › (one drawing),
 * Sync › (multi-chart layouts), Hide, Lock or Unlock, Remove. A transient drawing (the
 * Simulation forecast path) gets only the rows it registered: Settings… and Remove.
 */
export function drawingContextMenuItems(
  target: DrawingMenuTarget,
  state: DrawingMenuState,
  actions: DrawingMenuActions
): ActionMenuEntry[] {
  const settings: ActionMenuEntry = {
    kind: "action",
    id: "settings",
    label: "Settings…",
    icon: icon(Settings),
    onSelect: actions.settings,
  };
  const remove: ActionMenuEntry = {
    kind: "action",
    id: "remove",
    label: "Remove",
    icon: icon(Trash2),
    tone: "danger",
    shortcut: shortcutText("remove_object", state.apple),
    onSelect: actions.remove,
  };

  if (target.kind === "transient") {
    return transientMenuItems(target.registration).map((item) => {
      switch (item) {
        case "settings":
          return settings;
        case "remove":
          return remove;
      }
    });
  }

  const { drawings } = target;
  const [first] = drawings;
  const cloneKeys = chartShortcut("clone_drawing").keys[0];
  const locked = drawings.length > 0 && drawings.every(({ locked }) => locked);
  const shared = <Value>(read: (drawing: Drawing) => Value) =>
    first !== undefined &&
    drawings.every((drawing) => read(drawing) === read(first))
      ? read(first)
      : null;
  const sync = shared((drawing) => drawingSyncChoice(drawing.sync));
  const presets = PRESETS.flatMap((preset) => {
    if (state.interval === null && preset !== "all") {
      return [];
    }
    // Without an interval only All intervals is offered, which needs none.
    const visibility =
      state.interval === null
        ? decodeIntervalVisibility(undefined)
        : intervalVisibilityPreset(preset, state.interval);
    const matches =
      first !== undefined &&
      drawings.every((drawing) =>
        sameVisibility(drawing.visibility, visibility)
      );
    return [{ preset, visibility, matches }];
  });
  const checkedPreset = CHECK_ORDER.find((preset) =>
    presets.some((row) => row.preset === preset && row.matches)
  );

  const items: ActionMenuEntry[] = [
    settings,
    { kind: "separator", id: "edit_separator" },
    {
      kind: "action",
      id: "clone",
      label: "Clone",
      icon: icon(CopyPlus),
      shortcut:
        cloneKeys === undefined
          ? undefined
          : shortcutKeysText(cloneKeys, state.apple),
      onSelect: actions.clone,
    },
    {
      kind: "action",
      id: "copy",
      label: "Copy",
      icon: icon(Copy),
      shortcut: shortcutText("copy_object", state.apple),
      onSelect: actions.copy,
    },
    { kind: "separator", id: "arrange_separator" },
    {
      kind: "submenu",
      id: "visual_order",
      label: "Visual order",
      icon: icon(Layers),
      items: ORDER_ROWS.map(
        ({ order, label }): ActionMenuEntry => ({
          kind: "action",
          id: `order_${order}`,
          label,
          onSelect: () => actions.reorder(order),
        })
      ),
    },
    {
      kind: "submenu",
      id: "visibility_on_intervals",
      label: "Visibility on intervals",
      icon: icon(Clock),
      items: presets.map(
        ({ preset, visibility }): ActionMenuEntry => ({
          kind: "radio",
          id: `visibility_${preset}`,
          label: INTERVAL_VISIBILITY_PRESET_LABELS[preset],
          checked: preset === checkedPreset,
          onSelect: () => actions.setIntervalVisibility(visibility),
        })
      ),
    },
  ];
  if (drawings.length === 1) {
    items.push({
      kind: "submenu",
      id: "template",
      label: "Template",
      icon: icon(LayoutTemplate),
      items: drawingTemplateItems(state.templates, actions),
    });
  }
  if (state.syncAvailable) {
    items.push({
      kind: "submenu",
      id: "sync",
      label: "Sync",
      icon: icon(Link2),
      items: DRAWING_SYNC_CHOICES.map(
        (choice): ActionMenuEntry => ({
          kind: "radio",
          id: `sync_${choice}`,
          label: DRAWING_SYNC_LABELS[choice],
          checked: sync === choice,
          onSelect: () => actions.setSync(choice),
        })
      ),
    });
  }
  items.push(
    { kind: "separator", id: "state_separator" },
    {
      kind: "action",
      id: "hide",
      label: "Hide",
      icon: icon(EyeOff),
      onSelect: actions.hide,
    },
    {
      kind: "action",
      id: "lock",
      label: locked ? "Unlock" : "Lock",
      icon: icon(locked ? LockOpen : Lock),
      onSelect: () => actions.setLocked(!locked),
    },
    remove
  );
  return items;
}

/** The drawing session calls the menu rows make (a `DrawingSession` fits it). */
export type DrawingMenuSession = Pick<
  DrawingSession,
  | "requestSettings"
  | "cloneDrawings"
  | "copySelection"
  | "reorder"
  | "setIntervalVisibility"
  | "replaceDrawings"
  | "setSync"
  | "setHidden"
  | "setLocked"
  | "removeDrawings"
  | "removeSelection"
>;

/** `drawing` with the default style of its tool; its content stays. */
export function drawingWithDefaultStyle(drawing: Drawing): Drawing | null {
  return applyDrawingTemplate(
    drawing,
    drawingTemplate("default", "", drawing.tool, DRAWING_DEFAULTS)
  );
}

/**
 * The rows' actions on the session for `target`. Applying a template is one undo step for
 * all the drawings; Remove of a transient drawing calls its owner (`removeSelection`).
 */
export function drawingMenuActions(
  session: DrawingMenuSession,
  target: DrawingMenuTarget,
  saveTemplateAs: () => void
): DrawingMenuActions {
  const drawings = target.kind === "stored" ? target.drawings : [];
  const ids = drawings.map(({ id }) => id);
  return {
    settings: () =>
      target.kind === "stored"
        ? session.requestSettings(ids)
        : session.requestSettings(),
    clone: () => session.cloneDrawings(ids),
    copy: () => {
      session.copySelection();
    },
    reorder: (order) => session.reorder(ids, order),
    setIntervalVisibility: (visibility) =>
      session.setIntervalVisibility(ids, visibility),
    saveTemplateAs,
    applyTemplate: (template) => {
      const styled = drawings.flatMap((drawing) => {
        const next =
          template === null
            ? drawingWithDefaultStyle(drawing)
            : applyDrawingTemplate(drawing, template);
        return next === null ? [] : [next];
      });
      if (styled.length > 0) {
        session.replaceDrawings("style", styled);
      }
    },
    setSync: (choice) => session.setSync(ids, choice),
    hide: () => session.setHidden(ids, true),
    setLocked: (locked) => session.setLocked(ids, locked),
    remove: () => {
      if (target.kind === "stored") {
        session.removeDrawings(ids);
      } else {
        session.removeSelection();
      }
    },
  };
}

/** The target of the session's selection: its stored drawings, or its transient drawing. */
export function selectedMenuTarget(
  session: Pick<DrawingSession, "selection" | "drawing" | "transients">
): DrawingMenuTarget | null {
  const { selection } = session;
  if (selection === null) {
    return null;
  }
  switch (selection.kind) {
    case "stored": {
      const drawings = selection.ids.flatMap((id) => {
        const drawing = session.drawing(id);
        return drawing === null ? [] : [drawing];
      });
      return drawings.length === 0 ? null : { kind: "stored", drawings };
    }
    case "transient": {
      const registration = session.transients.get(selection.id);
      return registration === null ? null : { kind: "transient", registration };
    }
  }
}
