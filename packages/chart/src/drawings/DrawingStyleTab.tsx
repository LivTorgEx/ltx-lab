import { Text } from "@livtorgex/ui-kit";

import type { ChartTheme } from "../display/chartTheme";
import type { JsonObject } from "../types/client/json";
import {
  DrawingFieldControl,
  type DrawingToolChoice,
} from "./DrawingFieldControl";
import { drawingFieldSections, type DrawingField } from "./settings/fieldTypes";

type Props = {
  fields: readonly DrawingField[];
  values: JsonObject;
  onChange: (values: JsonObject) => void;
  theme: ChartTheme;
  /** Whole-value replacements so far (a template): typed inputs start again on a change. */
  revision: number;
  /** The drawing's tool, for a `tool` field (one saved drawing). */
  tool?: DrawingToolChoice;
};

/**
 * The Style tab of a drawing's Settings dialog: its lines, fills, levels and switches by section,
 * two columns (label, control). Below `sm`, where the dialog is full screen, the label column is
 * only as wide as its labels (at most its 10rem), so a control such as an opacity slider keeps
 * the room for its track.
 */
export function DrawingStyleTab({
  fields,
  values,
  onChange,
  theme,
  revision,
  tool,
}: Props) {
  return (
    <div className="flex flex-col gap-6">
      {drawingFieldSections(fields).map((section, index) => (
        <section key={index} className="flex flex-col gap-3">
          {section.heading === null ? null : (
            <Text as="h3" variant="label" tone="muted">
              {section.heading}
            </Text>
          )}
          <div className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] items-center gap-x-4 gap-y-3 max-sm:grid-cols-[fit-content(10rem)_minmax(0,1fr)]">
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
