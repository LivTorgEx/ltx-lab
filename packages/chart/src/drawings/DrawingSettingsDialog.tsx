import { useId, useMemo, useState, type ReactNode } from "react";
import { Button, Dialog, DialogActions, Tab, Tabs } from "@livtorgex/ui-kit";

import { useChart } from "../context/chart";
import { readChartTheme } from "../display/chartTheme";
import type { IntervalVisibility } from "../types/client/chart";
import type { JsonObject } from "../types/client/json";
import type {
  DrawingStorageError,
  KLineChartNotice,
} from "../types/client/notice";
import { DrawingCoordinatesTab } from "./DrawingCoordinatesTab";
import type {
  DrawingPointPrices,
  DrawingToolChoice,
} from "./DrawingFieldControl";
import { DrawingInputsTab } from "./DrawingInputsTab";
import { DrawingStyleTab } from "./DrawingStyleTab";
import {
  DrawingTemplateMenu,
  useDrawingTemplates,
} from "./DrawingTemplateMenu";
import { DrawingTemplateSaveDialog } from "./DrawingTemplateSaveDialog";
import { DrawingTextTab } from "./DrawingTextTab";
import { DrawingVisibilityTab } from "./DrawingVisibilityTab";
import { barTimeline, type BarTimeline } from "./coordinates";
import type { DrawingSettingsTab } from "./drawingController";
import { drawingCommandLabel } from "./drawingHistory";
import {
  useDrawingSession,
  type DrawingSession,
} from "./drawingSessionContext";
import { DRAWING_TOOL_DEFINITIONS, MAX_TEXT_NOTE_LENGTH } from "./drawingTools";
import { drawingAtPoints, drawingBaseOf, normalizeNoteText } from "./serialize";
import {
  applyTransientFields,
  cancelDrawingSettings,
  commitDrawingSettings,
  drawingContentField,
  drawingFieldValues,
  drawingPointNames,
  drawingWithFieldValues,
  drawingWithPointPrice,
  drawingWithTool,
  fieldText,
  previewDrawingSettings,
  type DrawingFieldTable,
  type DrawingFieldTables,
} from "./settings/fieldTypes";
import type { Drawing } from "./types";

type Props = {
  /** The field tables of the tools (`drawings/settings/fieldTables.ts`). */
  fieldTables: DrawingFieldTables;
  /** One bar of the chart's timeframe (ms); `null` without a timeframe. */
  barMs: number | null;
  /** Runs `change` as one undo step labelled `label` (the chart's undo batch). */
  runInOneStep: (label: string, change: () => void) => void;
  /** "Template saved". */
  onNotice?: (notice: KLineChartNotice) => void;
  /** A template storage read or write failed. */
  onStorageError?: (error: DrawingStorageError) => void;
};

type TabId = "inputs" | "style" | "text" | "coordinates" | "visibility";

const TAB_LABELS: Readonly<Record<TabId, string>> = {
  inputs: "Inputs",
  style: "Style",
  text: "Text",
  coordinates: "Coordinates",
  visibility: "Visibility",
};

/** What the dialog edits, from the session's settings request or text edit. */
type Opened =
  | {
      kind: "stored";
      ids: readonly string[];
      tab: DrawingSettingsTab | null;
      /** Opened as the text dialog of a saved text note. */
      textEdit: boolean;
    }
  | { kind: "transient"; id: string }
  | { kind: "new_text"; id: string };

/** The edited values while the dialog is open. */
type Draft =
  | {
      kind: "stored";
      originals: readonly Drawing[];
      drawings: readonly Drawing[];
      /** The note's text when its table has no text field (text dialog); else `null`. */
      text: string | null;
      textEdit: boolean;
      timeline: BarTimeline | null;
    }
  | { kind: "transient"; id: string; values: JsonObject }
  | {
      kind: "new_text";
      /** The new note as Ok saves it: its text and style, point and visibility. */
      drawing: Drawing;
      /** The note's text when its table has no text field (text dialog); else `null`. */
      text: string | null;
      timeline: BarTimeline | null;
    };

type Shown = {
  key: string | null;
  draft: Draft | null;
  tab: TabId | null;
  /** Whole-draft replacements (a template): typed inputs start again. */
  revision: number;
  /** The name dialog of the footer's Save drawing template as… is open. */
  templateSaveOpen: boolean;
};

function openedOf(session: DrawingSession | null): Opened | null {
  if (session === null) {
    return null;
  }
  const { textEdit, settingsRequest } = session;
  if (textEdit !== null) {
    return textEdit.isNew
      ? { kind: "new_text", id: textEdit.id }
      : { kind: "stored", ids: [textEdit.id], tab: "text", textEdit: true };
  }
  if (settingsRequest === null) {
    return null;
  }
  return settingsRequest.kind === "stored"
    ? {
        kind: "stored",
        ids: settingsRequest.ids,
        tab: settingsRequest.tab,
        textEdit: false,
      }
    : { kind: "transient", id: settingsRequest.id };
}

function keyOf(opened: Opened | null): string | null {
  if (opened === null) {
    return null;
  }
  switch (opened.kind) {
    case "stored":
      return `stored:${opened.ids.join(",")}:${opened.tab ?? ""}:${opened.textEdit}`;
    case "transient":
      return `transient:${opened.id}`;
    case "new_text":
      return `new_text:${opened.id}`;
  }
}

/**
 * The tabs of one drawing: Inputs, Style and Text from its field table (Text also for the
 * note text of a text dialog, `text` not `null`), then Coordinates and Visibility.
 */
function drawingTabs(
  table: DrawingFieldTable | null,
  text: string | null
): TabId[] {
  const tabs: TabId[] = [];
  if ((table?.inputs.length ?? 0) > 0) {
    tabs.push("inputs");
  }
  if ((table?.style.length ?? 0) > 0) {
    tabs.push("style");
  }
  if ((table?.text.length ?? 0) > 0 || text !== null) {
    tabs.push("text");
  }
  tabs.push("coordinates", "visibility");
  return tabs;
}

/** The tabs of `draft`, in TradingView's order. */
function tabsOf(draft: Draft, table: DrawingFieldTable | null): TabId[] {
  switch (draft.kind) {
    case "transient":
      return ["inputs"];
    case "new_text":
      return drawingTabs(table, draft.text);
    case "stored":
      return draft.drawings.length > 1
        ? ["visibility"]
        : drawingTabs(table, draft.text);
  }
}

/** The drawing the tabs show: the (first) stored drawing, or the new text note. */
function shownDrawing(draft: Draft | null): Drawing | null {
  if (draft === null) {
    return null;
  }
  switch (draft.kind) {
    case "stored":
      return draft.drawings[0] ?? null;
    case "new_text":
      return draft.drawing;
    case "transient":
      return null;
  }
}

/**
 * The new text note `created`, just saved with its text, with what the dialog edited on its
 * draft `edited`: the point, the visibility and, when its table has the text field
 * (`styled`), the Text tab's text and style. Without that field it keeps the text it was
 * saved with and its default style.
 */
function newTextWithEdits(
  created: Drawing,
  edited: Drawing,
  styled: boolean
): Drawing | null {
  const { visibility } = edited;
  if (styled) {
    return { ...edited, ...drawingBaseOf(created), visibility };
  }
  const moved = drawingAtPoints(created, edited.points);
  return moved === null ? null : { ...moved, visibility };
}

/**
 * The Settings dialog of the selected drawings, and the text dialog of a placed text note
 * (`DrawingSessionProvider` mounts it). Title: the tool; tabs Inputs, Style and Text (the
 * tool's field table), Coordinates and Visibility; several drawings share the Visibility tab;
 * a transient drawing (the forecast path) has its Inputs only. The tab row shows even with one
 * tab. Footer: Template, Cancel, Ok.
 * Edits show on the chart at once; Cancel, Esc and the close button restore the drawings, and
 * Ok saves them as one undo step. A transient drawing's edits go to its owner on Ok. A placed
 * text note opens on its Text tab with the same tabs and footer; it is saved with Ok (once it
 * has text) with its edits, and Cancel removes it.
 */
export function DrawingSettingsDialog({
  fieldTables,
  barMs,
  runInOneStep,
  onNotice,
  onStorageError,
}: Props) {
  const session = useDrawingSession();
  const chart = useChart();
  const theme = useMemo(() => readChartTheme(chart?.getDom() ?? null), [chart]);
  const baseId = useId();

  const opened = openedOf(session);
  const openKey = keyOf(opened);
  const [shown, setShown] = useState<Shown>({
    key: null,
    draft: null,
    tab: null,
    revision: 0,
    templateSaveOpen: false,
  });

  // A new request starts a new draft from the stored drawings (adjusted during render).
  if (shown.key !== openKey) {
    let draft: Draft | null = null;
    let tab: TabId | null = null;
    if (opened !== null && session !== null) {
      switch (opened.kind) {
        case "stored": {
          const drawings = opened.ids.flatMap((id) => {
            const drawing = session.drawing(id);
            return drawing === null ? [] : [drawing];
          });
          const [first] = drawings;
          const table =
            first === undefined ? null : fieldTables.stored(first.tool);
          draft =
            first === undefined
              ? null
              : {
                  kind: "stored",
                  originals: drawings,
                  drawings,
                  text:
                    opened.textEdit && drawingContentField(table) === null
                      ? (session.textEdit?.text ?? "")
                      : null,
                  textEdit: opened.textEdit,
                  timeline: barTimeline(chart?.getDataList() ?? [], barMs),
                };
          tab = opened.tab;
          break;
        }
        case "transient": {
          const registration = session.transients.get(opened.id);
          draft =
            registration === null
              ? null
              : {
                  kind: "transient",
                  id: opened.id,
                  values: registration.fields,
                };
          break;
        }
        case "new_text": {
          const edit = session.textEdit;
          draft =
            edit === null || !edit.isNew
              ? null
              : {
                  kind: "new_text",
                  drawing: edit.draft,
                  text:
                    drawingContentField(fieldTables.stored(edit.draft.tool)) ===
                    null
                      ? ""
                      : null,
                  timeline: barTimeline(chart?.getDataList() ?? [], barMs),
                };
          tab = "text";
          break;
        }
      }
    }
    setShown({
      key: openKey,
      draft,
      tab,
      revision: shown.revision + 1,
      templateSaveOpen: false,
    });
  }

  const draft = shown.draft;
  const first = shownDrawing(draft);
  // The footer's Template edits one drawing: a stored drawing alone, or the new text note.
  const single =
    first !== null && (draft?.kind !== "stored" || draft.drawings.length === 1)
      ? first
      : null;
  const templates = useDrawingTemplates(single?.tool ?? null, onStorageError);

  if (session === null || draft === null) {
    return null;
  }

  const registration =
    draft.kind === "transient" ? session.transients.get(draft.id) : null;
  const table: DrawingFieldTable | null = (() => {
    switch (draft.kind) {
      case "stored":
      case "new_text":
        return first === null ? null : fieldTables.stored(first.tool);
      case "transient":
        return registration === null
          ? null
          : fieldTables.transient(registration.kind);
    }
  })();
  const contentField = drawingContentField(table);
  const tabs = tabsOf(draft, table);
  const current: TabId =
    shown.tab !== null && tabs.includes(shown.tab)
      ? shown.tab
      : (tabs[0] ?? "visibility");
  const tabId = (id: TabId) => `${baseId}-tab-${id}`;
  const panelId = `${baseId}-panel`;

  const title = (() => {
    switch (draft.kind) {
      case "stored":
        return draft.drawings.length > 1 || first === null
          ? "Drawings"
          : DRAWING_TOOL_DEFINITIONS[first.tool].label;
      case "transient":
        return registration?.label ?? "Settings";
      case "new_text":
        return DRAWING_TOOL_DEFINITIONS[draft.drawing.tool].label;
    }
  })();

  const setDraft = (next: Draft, revision = shown.revision) =>
    setShown({ ...shown, draft: next, revision });

  /**
   * Edits of the drawings: saved ones show on the chart at once, nothing saved; the new text
   * note, not stored yet, takes them on Ok.
   */
  const editDrawings = (drawings: readonly Drawing[], revision?: number) => {
    switch (draft.kind) {
      case "stored":
        setDraft({ ...draft, drawings }, revision);
        previewDrawingSettings(session, drawings);
        return;
      case "new_text": {
        const [drawing] = drawings;
        if (drawing !== undefined) {
          setDraft({ ...draft, drawing }, revision);
        }
        return;
      }
      case "transient":
        return;
    }
  };

  const close = () => {
    switch (draft.kind) {
      case "stored":
        if (draft.textEdit) {
          session.cancelText();
        } else {
          session.closeSettings();
        }
        return;
      case "transient":
        session.closeSettings();
        return;
      case "new_text":
        session.cancelText();
        return;
    }
  };

  const cancel = () => {
    if (draft.kind === "stored") {
      cancelDrawingSettings(session);
    }
    close();
  };

  const newText =
    draft.kind === "new_text"
      ? contentField === null
        ? (draft.text ?? "")
        : (fieldText(drawingFieldValues(draft.drawing), contentField.path) ??
          "")
      : "";
  const okDisabled =
    draft.kind === "new_text" && normalizeNoteText(newText) === "";

  const ok = () => {
    switch (draft.kind) {
      case "stored": {
        const { originals, drawings, text } = draft;
        const label =
          first === null ? "" : DRAWING_TOOL_DEFINITIONS[first.tool].label;
        const textChanged =
          text !== null &&
          normalizeNoteText(text) !==
            normalizeNoteText(session.textEdit?.text ?? "");
        if (textChanged) {
          runInOneStep(drawingCommandLabel("text", [label]), () => {
            commitDrawingSettings(session, originals, drawings);
            session.saveText(text);
          });
        } else {
          commitDrawingSettings(session, originals, drawings);
        }
        close();
        return;
      }
      case "transient":
        if (registration !== null) {
          applyTransientFields(registration, draft.values);
        }
        close();
        return;
      case "new_text": {
        if (okDisabled) {
          return;
        }
        const edited = draft.drawing;
        runInOneStep(
          drawingCommandLabel("create", [
            DRAWING_TOOL_DEFINITIONS[edited.tool].label,
          ]),
          () => {
            session.saveText(newText);
            const created = session.drawing(edited.id);
            const styled =
              created === null
                ? null
                : newTextWithEdits(created, edited, contentField !== null);
            if (styled !== null) {
              session.replaceDrawings("text", [styled]);
            }
          }
        );
        return;
      }
    }
  };

  const panel = (): ReactNode => {
    switch (draft.kind) {
      case "transient":
        return (
          <DrawingInputsTab
            fields={table?.inputs ?? []}
            values={draft.values}
            onChange={(values) => setDraft({ ...draft, values })}
            theme={theme}
            revision={shown.revision}
          />
        );
      case "stored":
      case "new_text":
        break;
    }
    const drawing = first;
    if (drawing === null) {
      return null;
    }
    const values = drawingFieldValues(drawing);
    const editValues = (next: JsonObject) => {
      const edited = drawingWithFieldValues(drawing, next);
      if (edited !== null) {
        editDrawings([edited]);
      }
    };
    // Several stored drawings share the Visibility tab.
    const edits = draft.kind === "stored" ? draft.drawings : [drawing];
    const editVisibility = (visibility: IntervalVisibility) =>
      editDrawings(edits.map((entry) => ({ ...entry, visibility })));
    // A `tool` field (the pitchforks' Style) switches the drawing in the draft; Ok saves it.
    const toolChoice: DrawingToolChoice = {
      value: drawing.tool,
      onChange: (tool) => {
        const switched = drawingWithTool(drawing, tool);
        if (switched !== null) {
          editDrawings([switched]);
        }
      },
    };
    // The price precision of the axis labels, also of the Inputs and Coordinates price fields.
    const pricePrecision = chart?.getSymbol()?.pricePrecision ?? 2;
    // A `point_price` field (a position's entry, profit and stop) moves a point in the draft.
    const pointPrices: DrawingPointPrices = {
      prices: drawing.points.map(({ value }) => value),
      pricePrecision,
      onChange: (point, price) => {
        const moved = drawingWithPointPrice(drawing, point, price);
        if (moved !== null) {
          editDrawings([moved]);
        }
      },
    };

    switch (current) {
      case "inputs":
        return (
          <DrawingInputsTab
            fields={table?.inputs ?? []}
            values={values}
            onChange={editValues}
            theme={theme}
            revision={shown.revision}
            tool={toolChoice}
            points={pointPrices}
          />
        );
      case "style":
        return (
          <DrawingStyleTab
            fields={table?.style ?? []}
            values={values}
            onChange={editValues}
            theme={theme}
            revision={shown.revision}
            tool={toolChoice}
          />
        );
      case "text": {
        const text = draft.text;
        return (
          <DrawingTextTab
            fields={table?.text ?? []}
            values={values}
            onChange={editValues}
            theme={theme}
            revision={shown.revision}
            tool={toolChoice}
            content={
              text === null
                ? undefined
                : {
                    value: text,
                    maxLength: MAX_TEXT_NOTE_LENGTH,
                    onChange: (next) => setDraft({ ...draft, text: next }),
                  }
            }
          />
        );
      }
      case "coordinates":
        return (
          <DrawingCoordinatesTab
            drawing={drawing}
            names={drawingPointNames(table, drawing.points.length)}
            timeline={draft.timeline}
            pricePrecision={pricePrecision}
            onChange={(edited) => editDrawings([edited])}
            revision={shown.revision}
          />
        );
      case "visibility":
        return (
          <div className="grid grid-cols-2">
            <DrawingVisibilityTab
              value={drawing.visibility}
              onChange={editVisibility}
            />
          </div>
        );
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          cancel();
        }
      }}
      title={title}
      size="md"
      // Several tabs: one height on every tab, so the tab row stays under the pointer.
      height={tabs.length > 1 ? "fixed" : "content"}
      fullScreen="auto"
      restoreFocus
      actions={
        <DialogActions>
          {single !== null ? (
            <>
              <DrawingTemplateMenu
                appearance="footer"
                drawing={single}
                templates={templates}
                onSaveAs={() =>
                  setShown((previous) => ({
                    ...previous,
                    templateSaveOpen: true,
                  }))
                }
                onApply={(styled) => editDrawings([styled], shown.revision + 1)}
              />
              <DrawingTemplateSaveDialog
                open={shown.templateSaveOpen}
                onOpenChange={(templateSaveOpen) =>
                  setShown((previous) => ({ ...previous, templateSaveOpen }))
                }
                drawing={single}
                templates={templates}
                onNotice={onNotice}
              />
            </>
          ) : null}
          <div className="flex-1" />
          <Button type="button" variant="secondary" size="sm" onClick={cancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={okDisabled}
            onClick={ok}
          >
            Ok
          </Button>
        </DialogActions>
      }
    >
      {/* A dialog with a height (fixed, or full screen) keeps the tab row in place and scrolls
          the tab's content under it; a dialog as tall as its content is unchanged. */}
      <div className="flex h-full min-h-0 flex-col gap-4">
        {/* The tab row shows with one tab too (the forecast path's Inputs, the Visibility of
            several drawings): every drawing Settings dialog has its title and tab row. */}
        <Tabs ariaLabel="Drawing settings sections">
          {tabs.map((id) => (
            <Tab
              key={id}
              id={tabId(id)}
              aria-controls={panelId}
              selected={id === current}
              onClick={() => setShown({ ...shown, tab: id })}
            >
              {TAB_LABELS[id]}
            </Tab>
          ))}
        </Tabs>
        {/* Keyed by the tab: another tab starts at its top. */}
        <div
          key={current}
          id={panelId}
          role="tabpanel"
          aria-labelledby={tabId(current)}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto"
        >
          {panel()}
        </div>
      </div>
    </Dialog>
  );
}
