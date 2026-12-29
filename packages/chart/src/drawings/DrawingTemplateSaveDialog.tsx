import { useRef, useState, type FormEvent } from "react";
import { Button, Dialog, DialogActions, TextField } from "@livtorgex/ui-kit";

import { SETTINGS_TEMPLATE_SAVED } from "../settings/settingsTemplateStorage";
import type { KLineChartNotice } from "../types/client/notice";
import type { DrawingTemplates } from "./DrawingTemplateMenu";
import type { Drawing } from "./types";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The drawing whose style is saved. */
  drawing: Drawing;
  templates: DrawingTemplates;
  /** "Template saved". */
  onNotice?: (notice: KLineChartNotice) => void;
};

/** Longest template name (as the chart Settings templates). */
const MAX_NAME_LENGTH = 64;

/**
 * The name dialog of Save drawing template as… (the Template menu of the floating toolbar, of
 * the drawing context menu and of the Settings dialog footer). A saved template of the same
 * name is replaced; the dialog closes once the template is saved.
 */
export function DrawingTemplateSaveDialog({
  open,
  onOpenChange,
  drawing,
  templates,
  onNotice,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const trimmed = name.trim();
  const replaces = templates.templates.some(
    (template) => template.name === trimmed
  );

  const changeOpen = (next: boolean) => {
    if (!next) {
      setName("");
    }
    onOpenChange(next);
  };

  const save = (event?: FormEvent) => {
    event?.preventDefault();
    if (trimmed === "") {
      return;
    }
    void templates.save(drawing, trimmed).then((saved) => {
      if (saved) {
        onNotice?.({ kind: "done", message: SETTINGS_TEMPLATE_SAVED });
        changeOpen(false);
      }
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={changeOpen}
      title="Save drawing template as"
      size="sm"
      initialFocusRef={inputRef}
      restoreFocus
      actions={
        <DialogActions>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => changeOpen(false)}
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
            replaces ? "The saved template of this name is replaced" : undefined
          }
          onChange={(event) => setName(event.target.value)}
        />
      </form>
    </Dialog>
  );
}
