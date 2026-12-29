import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, LayoutTemplate } from "lucide-react";
import { ActionMenu, Button, Icon, type ButtonSize } from "@livtorgex/ui-kit";

import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import type { DrawingStorageError } from "../types/client/notice";
import { drawingStorageError } from "./browserDrawingStorage";
import {
  drawingTemplateItems,
  drawingWithDefaultStyle,
} from "./drawingContextMenuItems";
import { createDrawingId } from "./drawingId";
import {
  applyDrawingTemplate,
  browserDrawingTemplateStorage,
  drawingTemplateOf,
} from "./drawingTemplates";
import type {
  ChartDrawingTemplate,
  ChartDrawingTemplateStorage,
  Drawing,
  DrawingTool,
} from "./types";

/** The saved templates of one tool, and how they change. */
export type DrawingTemplates = {
  templates: readonly ChartDrawingTemplate[];
  /**
   * Saves `drawing`'s style as `name` (a saved template of that name is replaced); resolves
   * whether it was saved. A failure goes to `onStorageError`.
   */
  save: (drawing: Drawing, name: string) => Promise<boolean>;
  remove: (template: ChartDrawingTemplate) => void;
};

type ReportError = (error: DrawingStorageError) => void;

function storageFailure(
  reason: Error | string | null | undefined,
  access: "read" | "write"
): DrawingStorageError {
  return drawingStorageError(
    "templates",
    null,
    reason instanceof Error ? reason : null,
    access
  );
}

/**
 * Page-wide count of template saves and removals. Every `useDrawingTemplates` reads it, so a
 * template saved or removed through one reader (the floating toolbar, the Settings dialog's
 * footer, the drawing context menu, another chart on the page) makes all of them load again.
 */
let templatesChanges = 0;
const templatesListeners = new Set<() => void>();

function subscribeTemplatesChanges(listener: () => void): () => void {
  templatesListeners.add(listener);
  return () => {
    templatesListeners.delete(listener);
  };
}

function templatesChangesCount(): number {
  return templatesChanges;
}

/** A template was saved or removed: every reader on the page loads again. */
function notifyTemplatesChanged(): void {
  templatesChanges += 1;
  templatesListeners.forEach((listener) => listener());
}

/**
 * The drawing templates of `tool` (`null`: none), from the adapter's drawing storage, or the
 * browser storage without one. Every chart shares them, and every reader shows a save or a
 * removal made through any other reader on the page.
 */
export function useDrawingTemplates(
  tool: DrawingTool | null,
  onStorageError?: ReportError
): DrawingTemplates {
  const adapterTemplates = useKLineChartDataAdapter().drawingStorage?.templates;
  const [loaded, setLoaded] = useState<{
    tool: DrawingTool;
    templates: readonly ChartDrawingTemplate[];
  } | null>(null);
  const generation = useSyncExternalStore(
    subscribeTemplatesChanges,
    templatesChangesCount,
    templatesChangesCount
  );
  const errorRef = useRef(onStorageError);
  useEffect(() => {
    errorRef.current = onStorageError;
  }, [onStorageError]);

  const storageOf = (report: ReportError): ChartDrawingTemplateStorage =>
    adapterTemplates ?? browserDrawingTemplateStorage(report);

  useEffect(() => {
    if (tool === null) {
      return;
    }
    let active = true;
    const report = (error: DrawingStorageError) => errorRef.current?.(error);
    const storage = adapterTemplates ?? browserDrawingTemplateStorage(report);
    storage.load(tool).then(
      (templates) => {
        if (active) {
          setLoaded({ tool, templates });
        }
      },
      (reason: Error | string | null | undefined) =>
        report(storageFailure(reason, "read"))
    );
    return () => {
      active = false;
    };
  }, [tool, adapterTemplates, generation]);

  const templates =
    loaded !== null && loaded.tool === tool ? loaded.templates : [];

  return {
    templates,
    save: (drawing, name) => {
      const existing = templates.find((template) => template.name === name);
      const template = drawingTemplateOf(
        drawing,
        existing?.id ?? createDrawingId(),
        name
      );
      if (template === null) {
        return Promise.resolve(false);
      }
      let failed = false;
      const report = (error: DrawingStorageError) => {
        failed = true;
        errorRef.current?.(error);
      };
      return storageOf(report)
        .save(template)
        .then(
          () => {
            notifyTemplatesChanged();
            return !failed;
          },
          (reason: Error | string | null | undefined) => {
            report(storageFailure(reason, "write"));
            return false;
          }
        );
    },
    remove: (template) => {
      const report = (error: DrawingStorageError) => errorRef.current?.(error);
      storageOf(report)
        .remove(template.id)
        .then(
          () => notifyTemplatesChanged(),
          (reason: Error | string | null | undefined) =>
            report(storageFailure(reason, "write"))
        );
    },
  };
}

type Props = {
  /** The drawing that a template restyles. */
  drawing: Drawing;
  templates: DrawingTemplates;
  /** The drawing with the chosen template's (or the default) style. */
  onApply: (drawing: Drawing) => void;
  /**
   * Save drawing template as…: the host opens its `DrawingTemplateSaveDialog`, which the
   * drawing context menu's Template › opens too.
   */
  onSaveAs: () => void;
  /** `toolbar`: an icon button (floating toolbar); `footer`: the dialog's Template button. */
  appearance: "toolbar" | "footer";
  size?: ButtonSize;
};

/**
 * The Template menu of a drawing (floating toolbar, Settings dialog footer): Save drawing
 * template as… (`onSaveAs`), Apply default drawing template, the saved templates of the tool
 * and Remove template ›. A template keeps the style only; the drawing keeps its texts and
 * cells.
 */
export function DrawingTemplateMenu({
  drawing,
  templates,
  onApply,
  onSaveAs,
  appearance,
  size = "sm",
}: Props) {
  const apply = (next: Drawing | null) => {
    if (next !== null) {
      onApply(next);
    }
  };

  const items = drawingTemplateItems(templates.templates, {
    saveTemplateAs: onSaveAs,
    applyTemplate: (template) =>
      apply(
        template === null
          ? drawingWithDefaultStyle(drawing)
          : applyDrawingTemplate(drawing, template)
      ),
    removeTemplate: templates.remove,
  });

  return (
    <ActionMenu
      label="Template"
      align="start"
      side={appearance === "footer" ? "top" : "bottom"}
      items={items}
      renderTrigger={() =>
        appearance === "toolbar" ? (
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label="Template"
            title="Template"
          >
            <Icon icon={LayoutTemplate} size="sm" tone="current" />
          </Button>
        ) : (
          <Button type="button" variant="secondary" size={size}>
            Template
            <Icon icon={ChevronDown} size="sm" tone="current" />
          </Button>
        )
      }
    />
  );
}
