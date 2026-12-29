import { useRef, useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import {
  ActionMenu,
  Button,
  Dialog,
  DialogActions,
  Icon,
  TextField,
  type ActionMenuEntry,
} from "@livtorgex/ui-kit";

import type { ChartSettings } from "../types/client/chart";
import type { KLineChartNotice } from "../types/client/notice";
import {
  DEFAULT_SETTINGS_APPEARANCE,
  SETTINGS_TEMPLATE_SAVED,
  settingsAppearance,
  useSettingsTemplates,
  withSettingsTemplate,
  withoutSettingsTemplate,
  type ChartSettingsAppearance,
} from "./settingsTemplateStorage";

type Props = {
  /** The dialog's draft: Save as… stores its appearance. */
  draft: ChartSettings;
  /** Replaces the draft's appearance (Apply defaults, a saved template). */
  onApply: (appearance: ChartSettingsAppearance) => void;
  /** "Template saved" and the storage failures. */
  onNotice?: (notice: KLineChartNotice) => void;
};

/** Longest template name. */
const MAX_NAME_LENGTH = 64;

/**
 * The Template menu of the Settings dialog footer: Apply defaults, Save as… (asks for a name;
 * a saved name is replaced) and the saved templates, which every chart shares. Applying one
 * changes the draft only; Ok writes it.
 */
export function SettingsTemplateMenu({ draft, onApply, onNotice }: Props) {
  const { templates, update } = useSettingsTemplates(onNotice);
  const inputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const trimmed = name.trim();
  const replaces = templates.some((template) => template.name === trimmed);

  const changeSaving = (open: boolean) => {
    if (!open) {
      setName("");
    }
    setSaving(open);
  };

  const save = (event?: FormEvent) => {
    event?.preventDefault();
    if (trimmed === "") {
      return;
    }
    const template = { name: trimmed, appearance: settingsAppearance(draft) };
    if (update((saved) => withSettingsTemplate(saved, template))) {
      onNotice?.({ kind: "done", message: SETTINGS_TEMPLATE_SAVED });
      changeSaving(false);
    }
  };

  const items: ActionMenuEntry[] = [
    {
      kind: "action",
      id: "apply_defaults",
      label: "Apply defaults",
      onSelect: () => onApply(DEFAULT_SETTINGS_APPEARANCE),
    },
    {
      kind: "action",
      id: "save_as",
      label: "Save as…",
      onSelect: () => changeSaving(true),
    },
  ];
  if (templates.length > 0) {
    items.push(
      { kind: "separator", id: "templates_separator" },
      ...templates.map(
        (template, index): ActionMenuEntry => ({
          kind: "action",
          id: `template_${index}`,
          label: template.name,
          onSelect: () => onApply(template.appearance),
        })
      ),
      { kind: "separator", id: "remove_separator" },
      {
        kind: "submenu",
        id: "remove",
        label: "Remove template",
        items: templates.map(
          (template, index): ActionMenuEntry => ({
            kind: "action",
            id: `remove_${index}`,
            label: template.name,
            tone: "danger",
            onSelect: () => {
              update((saved) => withoutSettingsTemplate(saved, template.name));
            },
          })
        ),
      }
    );
  }

  return (
    <>
      <ActionMenu
        label="Template"
        align="start"
        side="top"
        items={items}
        renderTrigger={() => (
          <Button type="button" variant="secondary" size="sm">
            Template
            <Icon icon={ChevronDown} size="sm" tone="current" />
          </Button>
        )}
      />
      <Dialog
        open={saving}
        onOpenChange={changeSaving}
        title="Save template"
        size="sm"
        initialFocusRef={inputRef}
        restoreFocus
        actions={
          <DialogActions>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => changeSaving(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={trimmed === ""}
              onClick={() => save()}
            >
              Save
            </Button>
          </DialogActions>
        }
      >
        <form onSubmit={save}>
          <TextField
            ref={inputRef}
            label="Template name"
            value={name}
            maxLength={MAX_NAME_LENGTH}
            hint={
              replaces
                ? "The saved template of this name is replaced"
                : undefined
            }
            onChange={(event) => setName(event.target.value)}
          />
        </form>
      </Dialog>
    </>
  );
}
