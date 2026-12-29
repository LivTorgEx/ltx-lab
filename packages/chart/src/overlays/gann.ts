import { registerOverlay } from "klinecharts";

import { gannDefaults } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import type { SavedDrawingOverlayData } from "../drawings/figures";
import { GANN_TOOL_FEATURES, gannPrimitives } from "../drawings/geometry/gann";
import type { GannProperties, GannTool } from "../drawings/types";
import { levelToolFigures, levelToolFrame, toolClicks } from "./fibonacci";
import { pointTimeLabelFigures } from "./lines";

/**
 * The template of a Gann tool. A saved drawing passes its properties in `extendData`; while
 * it is drawn there are none and the tool's defaults are drawn.
 */
function registerGannTemplate(tool: GannTool): void {
  const defaults = gannDefaults(tool);
  registerOverlay<SavedDrawingOverlayData<GannProperties> | undefined>({
    name: DRAWING_TOOL_DEFINITIONS[tool].overlay,
    totalStep: toolClicks(tool) + 1,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: (params) => {
      const frame = levelToolFrame(params);
      const data = params.overlay.extendData;
      const primitives =
        frame === null
          ? []
          : gannPrimitives(tool, data?.properties ?? defaults, frame);
      return levelToolFigures(
        params.chart.getDom(),
        primitives,
        params.coordinates,
        data?.selected ?? false
      );
    },
    createXAxisFigures: pointTimeLabelFigures,
  });
}

/** The Gann tools of the drawing toolbar (slot 3): box, square fixed, square and fan. */
Object.values(GANN_TOOL_FEATURES).forEach(({ tool }) =>
  registerGannTemplate(tool)
);
