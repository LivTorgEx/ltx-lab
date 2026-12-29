import { Text, TextareaField } from "@livtorgex/ui-kit";

import type { ChartTheme } from "../display/chartTheme";
import type { JsonObject } from "../types/client/json";
import {
  DrawingFieldControl,
  type DrawingToolChoice,
} from "./DrawingFieldControl";
import { drawingFieldSections, type DrawingField } from "./settings/fieldTypes";

/** A text the tab edits outside the field values (a tool whose table has no text field). */
export type DrawingTextTabContent = {
  value: string;
  onChange: (text: string) => void;
  maxLength?: number;
};

type Props = {
  /** The Text tab fields of the tool: the multiline text, its style, alignment, word wrap. */
  fields: readonly DrawingField[];
  values: JsonObject;
  onChange: (values: JsonObject) => void;
  theme: ChartTheme;
  /** Whole-value replacements so far (a template): typed inputs start again on a change. */
  revision: number;
  /** The drawing's tool, for a `tool` field (one saved drawing). */
  tool?: DrawingToolChoice;
  /** A text box above the fields, for a text kept outside `values`. */
  content?: DrawingTextTabContent;
};

/**
 * The Text tab of a drawing's Settings dialog, and the text dialog a placed text tool opens:
 * the multiline text, then the text style fields by section.
 */
export function DrawingTextTab({
  fields,
  values,
  onChange,
  theme,
  revision,
  content,
  tool,
}: Props) {
  return (
    <div className="flex flex-col gap-6">
      {content === undefined ? null : (
        <TextareaField
          label="Text"
          autoFocus
          maxLength={content.maxLength}
          autoResize={{ minRows: 3, maxRows: 12 }}
          value={content.value}
          onChange={(event) => content.onChange(event.target.value)}
        />
      )}
      {drawingFieldSections(fields).map((section, index) => (
        <section key={index} className="flex flex-col gap-3">
          {section.heading === null ? null : (
            <Text as="h3" variant="label" tone="muted">
              {section.heading}
            </Text>
          )}
          <div className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] items-center gap-x-4 gap-y-3">
            {section.fields.map((field) => (
              <DrawingFieldControl
                key={field.path.join(".")}
                field={field}
                values={values}
                onChange={onChange}
                theme={theme}
                revision={revision}
                tool={tool}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
