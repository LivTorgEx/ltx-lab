/** Seasonality's template (`seasonality.ts`): the heatmap of monthly changes in its pane. */
export const SEASONALITY_INDICATOR = "Seasonality";

/** The price-pane part of Seasonality (`seasonalityProjection.ts`): the projection boxes. */
export const SEASONALITY_PROJECTION_INDICATOR = "Seasonality projection";

/**
 * An indicator the chart adds, edits, hides and removes together with another: the companion
 * template on the price pane takes the first `inputCount` inputs of its indicator. It is not
 * stored; its legend row is its indicator's.
 */
export type IndicatorCompanion = { name: string; inputCount: number };

/**
 * The companions by indicator name. Seasonality draws its projection boxes on the price pane
 * with the same Starting year and Color intensity cutoff %.
 */
const INDICATOR_COMPANIONS: ReadonlyMap<string, IndicatorCompanion> = new Map([
  [
    SEASONALITY_INDICATOR,
    { name: SEASONALITY_PROJECTION_INDICATOR, inputCount: 2 },
  ],
]);

/** The companion of the indicator template `name`, if it has one. */
export function indicatorCompanion(
  name: string
): IndicatorCompanion | undefined {
  return INDICATOR_COMPANIONS.get(name);
}

/** The template names of every companion: the legend and the menus show no row for them. */
export const COMPANION_INDICATOR_NAMES: ReadonlySet<string> = new Set(
  [...INDICATOR_COMPANIONS.values()].map(({ name }) => name)
);

/** The chart id of the companion of indicator `id`. */
export function companionIndicatorId(id: string): string {
  return `${id}:companion`;
}
