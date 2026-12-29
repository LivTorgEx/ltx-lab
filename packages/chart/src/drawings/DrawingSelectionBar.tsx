import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Ellipsis,
  Lock,
  LockOpen,
  PaintBucket,
  Palette,
  PenLine,
  Settings,
  Trash2,
  Type,
} from "lucide-react";
import {
  ActionMenu,
  Button,
  Icon,
  Toolbar,
  ToolbarDragHandle,
  ToolbarSeparator,
  Tooltip,
  type ToolbarOffset,
} from "@livtorgex/ui-kit";

import { useApplePlatform } from "../components/useChartHotkeys";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { readChartTheme } from "../display/chartTheme";
import type { JsonObject, JsonValue } from "../types/client/json";
import type {
  DrawingStorageError,
  KLineChartNotice,
} from "../types/client/notice";
import { partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import { DrawingColorControl } from "./DrawingColorControl";
import { DrawingFieldControl } from "./DrawingFieldControl";
import { DrawingFontSizeMenu } from "./DrawingFontSizeMenu";
import { DrawingLineStyleMenu } from "./DrawingLineStyleMenu";
import { DrawingLineWidthMenu } from "./DrawingLineWidthMenu";
import {
  DrawingTemplateMenu,
  useDrawingTemplates,
  type DrawingTemplates,
} from "./DrawingTemplateMenu";
import { DrawingTemplateSaveDialog } from "./DrawingTemplateSaveDialog";
import {
  drawingContextMenuItems,
  drawingMenuActions,
  selectedMenuTarget,
  type DrawingMenuTarget,
} from "./drawingContextMenuItems";
import { useDrawingSession } from "./drawingSessionContext";
import { timeframeVisibilityInterval } from "./intervalVisibility";
import {
  DEFAULT_DRAWING_TOOLBAR,
  drawingFieldValues,
  drawingsWithToolbarItem,
  drawingsWithValue,
  drawingWithFieldValues,
  fieldColor,
  fieldLineStyle,
  fieldNumber,
  fieldValue,
  NO_DRAWING_FIELD_TABLES,
  previewDrawingSettings,
  withFieldValue,
  applyTransientFields,
  commitDrawingSettings,
  type DrawingFieldPath,
  type DrawingFieldTables,
  type DrawingToolbarItem,
  type SharedToolbarItemKind,
} from "./settings/fieldTypes";
import type {
  TransientDrawingAction,
  TransientDrawingRegistration,
} from "./transientDrawings";
import type { Drawing } from "./types";

type Props = {
  /** A compact chart: larger touch targets. */
  compact?: boolean;
  /**
   * `ChartSettings` name of the chart: where the dragged toolbar position is kept
   * (`drawings.toolbarOffset`). Without it the position lasts while the chart is mounted.
   */
  settingsName?: string;
  /** The chart's timeframe (seconds): Visibility on intervals of More. */
  timeframe?: number | null;
  /** The field tables of the tools (`drawings/settings/fieldTables.ts`). */
  fieldTables?: DrawingFieldTables;
  /** "Template saved". */
  onNotice?: (notice: KLineChartNotice) => void;
  /** A template storage read or write failed. */
  onStorageError?: (error: DrawingStorageError) => void;
  /**
   * The name dialog of Save drawing template as… for the selected drawing, which the bar
   * mounts: pass these when the drawing context menu's Template › opens it too; without them
   * the bar keeps it itself (its Template button and More).
   */
  templateSaveOpen?: boolean;
  onTemplateSaveOpenChange?: (open: boolean) => void;
  /**
   * The saved templates of the selected drawing's tool, when the host lists them in the
   * drawing context menu too (one list: a template saved or removed shows in both); without
   * it the bar reads them itself.
   */
  templates?: DrawingTemplates;
};

function subscribeNothing(): () => void {
  return () => undefined;
}

function sub(path: DrawingFieldPath, key: string): DrawingFieldPath {
  return [...path, key];
}

/**
 * How a toolbar control's change reaches the drawings: `apply` saves it (one undo step);
 * `preview` shows a colour while its picker is open, and the close applies the last one.
 */
type ToolbarEdit = {
  apply: (values: JsonObject) => void;
  preview?: (values: JsonObject) => void;
};

/**
 * The floating toolbar of the selection, at the top centre of the chart viewport (a
 * `relative` container) and moved by its drag handle. It is as wide as its items, and they
 * wrap onto more rows when the viewport is narrower than that; on a compact chart they stay in
 * one row and scroll (an arrow at each end), so the bar covers one row of the chart at most.
 * One drawing: Template and the
 * style controls of its tool (line, fill and text colours, font size, line width and style), then
 * Settings, Lock, Remove and More (the drawing context menu). Several drawings: line colour,
 * width and style (applied to all that have them), Settings (Visibility), Lock and Remove. A
 * transient drawing (the forecast path): its fields, its owner's buttons (Continue drawing),
 * Settings and Remove. The bar mounts the
 * name dialog of Save drawing template as…, so the Template button, More and the drawing
 * context menu open it whatever the tool's toolbar lists.
 */
export function DrawingSelectionBar({
  compact = false,
  settingsName,
  timeframe = null,
  fieldTables = NO_DRAWING_FIELD_TABLES,
  onNotice,
  onStorageError,
  templateSaveOpen,
  onTemplateSaveOpenChange,
  templates: hostTemplates,
}: Props) {
  const session = useDrawingSession();
  const chart = useChart();
  const storedOffset = useChartSettings().drawings.toolbarOffset;
  const apple = useApplePlatform();
  const theme = useMemo(() => readChartTheme(chart?.getDom() ?? null), [chart]);
  const [ownOffset, setOwnOffset] = useState<ToolbarOffset | null>(null);
  /** The drawing whose template name dialog is open (the bar keeps it itself). */
  const [ownSaveFor, setOwnSaveFor] = useState<string | null>(null);

  const transients = session?.transients ?? null;
  const transientId =
    session?.selection?.kind === "transient" ? session.selection.id : null;
  const registration = useSyncExternalStore(
    transients?.subscribe ?? subscribeNothing,
    () =>
      transients === null || transientId === null
        ? null
        : transients.get(transientId),
    () => null
  );

  const target: DrawingMenuTarget | null =
    session === null
      ? null
      : registration !== null
        ? { kind: "transient", registration }
        : selectedMenuTarget(session);
  const drawings = target?.kind === "stored" ? target.drawings : [];
  const single = drawings.length === 1 ? (drawings[0] ?? null) : null;
  const ids = drawings.map(({ id }) => id);
  const ownTemplates = useDrawingTemplates(
    hostTemplates === undefined ? (single?.tool ?? null) : null,
    onStorageError
  );
  const templates = hostTemplates ?? ownTemplates;

  if (session === null || target === null) {
    return null;
  }

  const size = compact ? "md" : "sm";
  const offset = settingsName === undefined ? ownOffset : storedOffset;
  const changeOffset = (next: ToolbarOffset) => {
    if (settingsName === undefined) {
      setOwnOffset(next);
      return;
    }
    partialUpdateChartSettings(settingsName, (previous) => ({
      drawings: { ...previous.drawings, toolbarOffset: next },
    }));
    notifyChartSettingsUpdated(settingsName);
  };
  const saveOpen =
    templateSaveOpen ?? (single !== null && ownSaveFor === single.id);
  const changeSaveOpen = (open: boolean) => {
    setOwnSaveFor(open && single !== null ? single.id : null);
    onTemplateSaveOpenChange?.(open);
  };

  /**
   * A style control of the toolbar over `values` of `owner` (the drawing or drawings it edits;
   * another selection gets new controls). `edit.apply` saves the changed values; a colour
   * picker shows its picks through `edit.preview` and saves the last one when it closes.
   */
  const control = (
    item: DrawingToolbarItem,
    index: number,
    values: JsonObject,
    edit: ToolbarEdit,
    owner: string
  ): ReactNode => {
    const { apply, preview } = edit;
    const set = (path: DrawingFieldPath, value: JsonValue) =>
      apply(withFieldValue(values, path, value));
    const previewAt =
      preview === undefined
        ? undefined
        : (path: DrawingFieldPath, value: JsonValue) =>
            preview(withFieldValue(values, path, value));
    const key = `${owner}:${item.kind}-${index}`;
    switch (item.kind) {
      case "template":
        return single === null ? null : (
          <DrawingTemplateMenu
            key={key}
            appearance="toolbar"
            size={size}
            drawing={single}
            templates={templates}
            onSaveAs={() => changeSaveOpen(true)}
            onApply={(styled) => session.replaceDrawings("style", [styled])}
          />
        );
      case "line_color":
      case "text_color":
      case "color": {
        const color = fieldColor(values, item.path);
        const label =
          item.kind === "color"
            ? item.label
            : item.kind === "line_color"
              ? "Line color"
              : "Text color";
        const colorIcon =
          item.kind === "color"
            ? Palette
            : item.kind === "line_color"
              ? PenLine
              : Type;
        return color === null ? null : (
          <DrawingColorControl
            key={key}
            ariaLabel={label}
            value={color}
            theme={theme}
            size={size}
            icon={<Icon icon={colorIcon} size="sm" tone="current" />}
            onChange={(next) => set(item.path, next)}
            onPreview={
              previewAt === undefined
                ? undefined
                : (next) => previewAt(item.path, next)
            }
          />
        );
      }
      case "fill": {
        const color = fieldColor(values, sub(item.path, "color"));
        // A picked fill colour also turns the fill on.
        const filled = (next: JsonValue) =>
          withFieldValue(
            withFieldValue(values, sub(item.path, "color"), next),
            sub(item.path, "visible"),
            true
          );
        return color === null ? null : (
          <DrawingColorControl
            key={key}
            ariaLabel="Fill"
            value={color}
            theme={theme}
            size={size}
            icon={<Icon icon={PaintBucket} size="sm" tone="current" />}
            onChange={(next) => apply(filled(next))}
            onPreview={
              preview === undefined
                ? undefined
                : (next) => preview(filled(next))
            }
          />
        );
      }
      case "font_size": {
        const fontSize = fieldNumber(values, item.path);
        return fontSize === null ? null : (
          <DrawingFontSizeMenu
            key={key}
            appearance="toolbar"
            size={size}
            value={fontSize}
            onChange={(next) => set(item.path, next)}
          />
        );
      }
      case "line_width": {
        const width = fieldNumber(values, item.path);
        return width === null ? null : (
          <DrawingLineWidthMenu
            key={key}
            appearance="toolbar"
            size={size}
            value={width}
            onChange={(next) => set(item.path, next)}
          />
        );
      }
      case "line_style": {
        const style = fieldLineStyle(values, item.path);
        return style === null ? null : (
          <DrawingLineStyleMenu
            key={key}
            appearance="toolbar"
            size={size}
            value={style}
            onChange={(next) => set(item.path, next)}
          />
        );
      }
      case "field":
        return (
          <DrawingFieldControl
            key={key}
            layout="toolbar"
            field={item.field}
            values={values}
            onChange={apply}
            theme={theme}
            revision={0}
          />
        );
    }
  };

  // A transient drawing's edits go to its owner at once; nothing is saved or undone.
  const transientItems = (entry: TransientDrawingRegistration): ReactNode[] =>
    (fieldTables.transient(entry.kind)?.toolbar ?? []).map((item, index) =>
      control(
        item,
        index,
        entry.fields,
        { apply: (values) => applyTransientFields(entry, values) },
        entry.id
      )
    );

  /** A button of a transient drawing's owner; disabled with its reason in the tooltip. */
  const actionButton = (action: TransientDrawingAction): ReactNode => {
    const title =
      action.disabledReason === null
        ? action.label
        : `${action.label}: ${action.disabledReason}`;
    return (
      <Tooltip key={action.id} content={title}>
        <span className="inline-flex">
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label={title}
            disabled={action.disabledReason !== null}
            onClick={action.onSelect}
          >
            <Icon icon={action.icon} size="sm" tone="current" />
          </Button>
        </span>
      </Tooltip>
    );
  };

  const sharedKinds: readonly SharedToolbarItemKind[] = [
    "line_color",
    "line_width",
    "line_style",
  ];
  /** Several drawings: the shared controls, shown with the primary drawing's value. */
  const sharedItems = (): ReactNode[] =>
    sharedKinds.map((kind) => {
      const targets = drawingsWithToolbarItem(drawings, fieldTables, kind);
      const shown = targets[targets.length - 1];
      if (shown === undefined) {
        return null;
      }
      const originals = targets.map(({ drawing }) => drawing);
      const edited = (next: JsonObject) => {
        const value = fieldValue(next, shown.path);
        return value === undefined ? [] : drawingsWithValue(targets, value);
      };
      return control(
        { kind, path: shown.path },
        0,
        drawingFieldValues(shown.drawing),
        {
          apply: (next) =>
            commitDrawingSettings(session, originals, edited(next)),
          preview: (next) => previewDrawingSettings(session, edited(next)),
        },
        ids.join(",")
      );
    });

  const locked = drawings.length > 0 && drawings.every((entry) => entry.locked);
  const lockLabel = locked ? "Unlock" : "Lock";
  const LockIcon = locked ? Lock : LockOpen;
  const showSettings =
    registration === null || registration.menuItems.includes("settings");
  const showRemove =
    registration === null || registration.menuItems.includes("remove");

  /** One drawing's toolbar edits: each saved as one undo step; a colour previewed first. */
  const singleEdit = (drawing: Drawing): ToolbarEdit => ({
    apply: (values) => {
      const next = drawingWithFieldValues(drawing, values);
      if (next !== null) {
        commitDrawingSettings(session, [drawing], [next]);
      }
    },
    preview: (values) => {
      const next = drawingWithFieldValues(drawing, values);
      if (next !== null) {
        previewDrawingSettings(session, [next]);
      }
    },
  });

  const styleItems: ReactNode[] =
    registration !== null
      ? transientItems(registration)
      : single !== null
        ? (
            fieldTables.stored(single.tool)?.toolbar ?? DEFAULT_DRAWING_TOOLBAR
          ).map((item, index) =>
            control(
              item,
              index,
              drawingFieldValues(single),
              singleEdit(single),
              single.id
            )
          )
        : sharedItems();

  return (
    <>
      <Toolbar
        ariaLabel={registration?.label ?? "Drawing toolbar"}
        appearance="floating"
        density="compact"
        wrap={!compact}
        scroll={compact}
        offset={offset}
        onOffsetChange={changeOffset}
        className="absolute left-1/2 top-2 z-20 w-max max-w-full -translate-x-1/2"
      >
        <ToolbarDragHandle title="Move" />
        {styleItems}
        {styleItems.some((item) => item !== null) ? <ToolbarSeparator /> : null}
        {(registration?.toolbarActions ?? []).map(actionButton)}
        {showSettings ? (
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label="Settings"
            title="Settings"
            onClick={() =>
              registration === null
                ? session.requestSettings(ids)
                : session.requestSettings()
            }
          >
            <Icon icon={Settings} size="sm" tone="current" />
          </Button>
        ) : null}
        {registration === null ? (
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label={lockLabel}
            title={lockLabel}
            pressed={locked}
            onClick={() => session.setLocked(ids, !locked)}
          >
            <Icon icon={LockIcon} size="sm" tone="current" />
          </Button>
        ) : null}
        {showRemove ? (
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label="Remove"
            title="Remove"
            onClick={() => session.removeSelection()}
          >
            <Icon icon={Trash2} size="sm" tone="current" />
          </Button>
        ) : null}
        {single !== null ? (
          <ActionMenu
            label="More"
            align="end"
            items={drawingContextMenuItems(
              target,
              {
                syncAvailable: session.syncAvailable,
                interval:
                  timeframe === null || !(timeframe > 0)
                    ? null
                    : timeframeVisibilityInterval(timeframe),
                templates: templates.templates,
                apple,
              },
              drawingMenuActions(session, target, () => changeSaveOpen(true))
            )}
            renderTrigger={() => (
              <Button
                type="button"
                variant="icon-ghost"
                size={size}
                aria-label="More"
                title="More"
              >
                <Icon icon={Ellipsis} size="sm" tone="current" />
              </Button>
            )}
          />
        ) : null}
      </Toolbar>
      {single !== null ? (
        <DrawingTemplateSaveDialog
          key={single.id}
          open={saveOpen}
          onOpenChange={changeSaveOpen}
          drawing={single}
          templates={templates}
          onNotice={onNotice}
        />
      ) : null}
    </>
  );
}
