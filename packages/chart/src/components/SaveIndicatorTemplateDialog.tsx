import { useRef, useState, type FormEvent } from "react";
import { Button, Dialog, DialogActions, TextField } from "@livtorgex/ui-kit";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Names of the saved templates: saving under one replaces it. */
  existingNames: readonly string[];
  /** Saves the chart's indicators under the typed name (trimmed, not empty). */
  onSave: (name: string) => void;
};

/**
 * "Save indicator template…" of the favourites menu: the template name and Save. A name that
 * is already saved is replaced, and the field says so.
 */
export function SaveIndicatorTemplateDialog({
  open,
  onOpenChange,
  existingNames,
  onSave,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const trimmed = name.trim();
  const replaces = existingNames.includes(trimmed);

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
    onSave(trimmed);
    changeOpen(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={changeOpen}
      title="Save indicator template"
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
          maxLength={64}
          hint={
            replaces ? "The saved template of this name is replaced" : undefined
          }
          onChange={(event) => setName(event.target.value)}
        />
      </form>
    </Dialog>
  );
}
