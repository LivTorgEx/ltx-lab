import type { Chart, Overlay, OverlayCreate, OverlayFilter } from "klinecharts";

/** The chart calls an overlay pool makes; a klinecharts `Chart` fits them. */
export type OverlayPoolChart = Pick<
  Chart,
  "createOverlay" | "overrideOverlay" | "removeOverlay"
> & {
  getOverlays(
    filter: OverlayFilter
  ): ReadonlyArray<Pick<Overlay, "id" | "zLevel">>;
};

/** `T` with every field present, the optional ones too (`undefined` when not set). */
export type EveryField<T> = { [K in keyof Required<T>]: T[K] };

/** How a layer draws its items with a pool: one overlay of one template per item key. */
export type OverlayPoolLayer<T, E> = {
  /** The overlay template. */
  readonly name: string;
  readonly groupId: string;
  key(item: T): string;
  /** The z-level of the overlay of `key`; klinecharts' own (the pane's overlay count) when none. */
  zLevel(key: string): number | undefined;
  points(item: T): NonNullable<OverlayCreate["points"]>;
  /**
   * What the template draws (`E`), every field set: klinecharts merges a new `extendData` into
   * the overlay's own, so a field left out would keep the value of the item the overlay drew
   * before.
   */
  extendData(item: T): EveryField<E>;
};

/** One overlay of a pool and the item it draws; a free overlay draws none and is hidden. */
export type OverlayPoolSlot<T> = {
  /** The klinecharts overlay id. */
  readonly id: string;
  key: string | null;
  item: T | null;
  visible: boolean;
};

/**
 * The overlays of one layer: they are reused for the items in view, so a layer never holds
 * more overlays than it once drew at the same time. Free overlays stay hidden in the pane
 * until the layer is cleared, so the pane's overlay count never drops while the layer is
 * drawn: klinecharts gives a new overlay that count as its z-level, and a drop would stack the
 * overlays created afterwards (drawings, alerts) below the layer's.
 */
export type OverlayPool<T> = {
  readonly slots: OverlayPoolSlot<T>[];
  /** The slot of each drawn item key. */
  readonly byKey: Map<string, OverlayPoolSlot<T>>;
};

export function createOverlayPool<T>(): OverlayPool<T> {
  return { slots: [], byKey: new Map() };
}

/**
 * The z-level klinecharts gives the hovered overlay; it gives the overlay its own z-level back
 * when the hover ends (on the next pointer move in the chart).
 */
export const HOVERED_Z_LEVEL = Number.MAX_SAFE_INTEGER;

/** The ids of the layer's overlays that klinecharts holds as hovered: one scan of its group. */
function hoveredIds<T, E>(
  chart: Pick<OverlayPoolChart, "getOverlays">,
  layer: OverlayPoolLayer<T, E>
): ReadonlySet<string> {
  const ids = new Set<string>();
  chart
    .getOverlays({ groupId: layer.groupId, name: layer.name })
    .forEach((overlay) => {
      if (overlay.zLevel === HOVERED_Z_LEVEL) {
        ids.add(overlay.id);
      }
    });
  return ids;
}

/**
 * Makes the pool draw exactly `shown` (an item per key):
 * - An item that keeps its key keeps its overlay; it is drawn again only when the item changed.
 * - The overlay of an item no longer shown is freed. A new item takes a free overlay (one
 *   `overrideOverlay` with its z-level, points and data) before any overlay is created; the
 *   rest are created in one `createOverlay` call, without ids (klinecharts scans every overlay
 *   for an id it is given).
 * - Free overlays left over are hidden, never removed (`OverlayPool`).
 * - An overlay klinecharts holds as hovered is not reused until its hover ends: klinecharts
 *   would give it back its old item's z-level then.
 */
export function syncOverlayPool<T, E>(
  chart: OverlayPoolChart,
  pool: OverlayPool<T>,
  layer: OverlayPoolLayer<T, E>,
  shown: readonly T[]
): void {
  const shownKeys = new Set(shown.map((item) => layer.key(item)));
  pool.slots.forEach((slot) => {
    if (slot.key !== null && !shownKeys.has(slot.key)) {
      pool.byKey.delete(slot.key);
      slot.key = null;
      slot.item = null;
    }
  });

  const free = pool.slots.filter((slot) => slot.key === null);
  let hovered: ReadonlySet<string> | null = null;
  let nextFree = 0;
  const takeFree = (): OverlayPoolSlot<T> | null => {
    while (nextFree < free.length) {
      const slot = free[nextFree];
      nextFree += 1;
      hovered = hovered ?? hoveredIds(chart, layer);
      if (slot !== undefined && !hovered.has(slot.id)) {
        return slot;
      }
    }
    return null;
  };

  // The items that get new overlays, by key: an item listed twice is drawn once, as listed last.
  const added = new Map<string, T>();
  shown.forEach((item) => {
    const key = layer.key(item);
    if (added.has(key)) {
      added.set(key, item);
      return;
    }
    const own = pool.byKey.get(key);
    if (own !== undefined) {
      if (own.item !== item) {
        chart.overrideOverlay({
          id: own.id,
          points: layer.points(item),
          extendData: layer.extendData(item),
        });
        own.item = item;
      }
      return;
    }
    const slot = takeFree();
    if (slot === null) {
      added.set(key, item);
      return;
    }
    const zLevel = layer.zLevel(key);
    chart.overrideOverlay({
      id: slot.id,
      visible: true,
      ...(zLevel === undefined ? {} : { zLevel }),
      points: layer.points(item),
      extendData: layer.extendData(item),
    });
    slot.key = key;
    slot.item = item;
    slot.visible = true;
    pool.byKey.set(key, slot);
  });

  free.forEach((slot) => {
    if (slot.key === null && slot.visible) {
      chart.overrideOverlay({ id: slot.id, visible: false });
      slot.visible = false;
    }
  });

  if (added.size === 0) {
    return;
  }
  const newItems = [...added];
  const created = chart.createOverlay(
    newItems.map(([key, item]): OverlayCreate => {
      const zLevel = layer.zLevel(key);
      return {
        name: layer.name,
        groupId: layer.groupId,
        points: layer.points(item),
        lock: true,
        ...(zLevel === undefined ? {} : { zLevel }),
        extendData: layer.extendData(item),
      };
    })
  );
  const ids = Array.isArray(created) ? created : [created];
  newItems.forEach(([key, item], index) => {
    const id = ids[index];
    if (id === undefined || id === null) {
      return;
    }
    const slot: OverlayPoolSlot<T> = { id, key, item, visible: true };
    pool.slots.push(slot);
    pool.byKey.set(key, slot);
  });
}

/** Removes every overlay of the pool: the layer draws nothing any more. */
export function clearOverlayPool<T>(
  chart: Pick<OverlayPoolChart, "removeOverlay">,
  pool: OverlayPool<T>
): void {
  pool.slots.forEach(({ id }) => chart.removeOverlay({ id }));
  pool.slots.length = 0;
  pool.byKey.clear();
}

/**
 * The overlay count a run's layers arrive with on a chart that shows the run from its mount.
 * It is taken where the layers mounted with the chart (`KLineChartRunArrivalCount`), in the
 * first effect there with that chart, before the chart has its bars: so it holds none of the
 * overlays that come with the bars (saved drawings, session breaks, price levels, the run's
 * spans and fills), whatever they are.
 */
export type RunArrivalCount = {
  /** The chart it was taken on. */
  readonly chart: Pick<OverlayPoolChart, "getOverlays">;
  /** The overlay count of the pane then. */
  readonly count: number;
  /** The ids of the pane's overlays then. */
  readonly ids: ReadonlySet<string>;
  /**
   * The ids of the pane's overlays in the chart's first view frame with bars, where the layers
   * mounted with the chart drew their first spans and fills (`markRunFirstView`); `null`
   * before it.
   */
  readonly viewIds: ReadonlySet<string> | null;
  /** The open position lines the run's line layer drew with its first items. */
  readonly lines: number;
  /** The overlays the run's span layer drew with its first items. */
  readonly spans: number;
  /** The overlays the run's fill layer drew with its first items. */
  readonly fills: number;
  /**
   * The z-level each overlay moved for the run (`restackForRunArrival`) had before, by id, so
   * a second run of the layers' effects moves none further.
   */
  readonly moved: Map<string, number>;
};

/** The ids of `overlays`. */
function overlayIds(
  overlays: ReadonlyArray<Pick<Overlay, "id">>
): ReadonlySet<string> {
  return new Set(overlays.map(({ id }) => id));
}

/** Takes the overlay count of pane `paneId` the run's layers arrive with (`RunArrivalCount`). */
export function takeRunArrivalCount(
  chart: Pick<OverlayPoolChart, "getOverlays">,
  paneId: string
): RunArrivalCount {
  const overlays = chart.getOverlays({ paneId });
  return {
    chart,
    count: overlays.length,
    ids: overlayIds(overlays),
    viewIds: null,
    lines: 0,
    spans: 0,
    fills: 0,
    moved: new Map(),
  };
}

/**
 * `taken` with the ids of the overlays of pane `paneId` now as its first view (`viewIds`), when
 * it was taken on `chart` and has no first view yet; otherwise `taken` as it is.
 */
export function markRunFirstView(
  taken: RunArrivalCount | null,
  chart: Pick<OverlayPoolChart, "getOverlays">,
  paneId: string
): RunArrivalCount | null {
  const shown = runArrivalOn(taken, chart);
  return shown === null || shown.viewIds !== null
    ? taken
    : { ...shown, viewIds: overlayIds(chart.getOverlays({ paneId })) };
}

/** `taken` when it was taken on `chart`; otherwise `null` (no count, or another chart's). */
export function runArrivalOn(
  taken: RunArrivalCount | null | undefined,
  chart: Pick<OverlayPoolChart, "getOverlays">
): RunArrivalCount | null {
  return taken !== null && taken !== undefined && taken.chart === chart
    ? taken
    : null;
}

/**
 * The z-level of the run's open position line at `index` among the lines its layer draws
 * with its first items: just below the count klinecharts gave that line when the layer drew
 * first (`taken` plus the lines before it). A saved drawing at that count, which was restored
 * after the line and so drew over it, still draws over it.
 */
export function runLineZLevel(taken: RunArrivalCount, index: number): number {
  return taken.count + index - 0.5;
}

/**
 * The overlay count the run's first spans and fills arrive with (`arrivalZLevels`): the taken
 * count and the run's lines, which its layers drew just before them.
 */
export function runItemsArrivalCount(taken: RunArrivalCount): number {
  return taken.count + taken.lines;
}

/**
 * Gives the overlays of pane `paneId` named `names` that came after `taken` was taken, before
 * the run's layers drew their first items, the z-levels they got when those layers mounted with
 * the chart. klinecharts gave each the pane's overlay count at its creation. Then that count
 * also held the run's open position lines, created where the count is taken, and, for an
 * overlay that came after the first view frame with bars, the spans and fills drawn in that
 * frame: each overlay is moved up by those.
 *
 * At one z-level klinecharts keeps the order the overlays had (a stable sort). An overlay that
 * came after the first view frame was also created after the saved drawings restored with the
 * bars, so a pass at the hovered z-level (`HOVERED_Z_LEVEL`, above every counted overlay) first
 * puts it after the overlays at its new z-level. One that came before that frame (with the
 * bars, before the drawings) stays before them.
 */
export function restackForRunArrival(
  chart: Pick<OverlayPoolChart, "getOverlays" | "overrideOverlay">,
  taken: RunArrivalCount,
  paneId: string,
  names: readonly string[]
): void {
  const items = taken.spans + taken.fills;
  names.forEach((name) => {
    chart.getOverlays({ paneId, name }).forEach(({ id, zLevel }) => {
      if (taken.ids.has(id)) {
        return;
      }
      const own = taken.moved.get(id) ?? zLevel;
      taken.moved.set(id, own);
      const afterView = taken.viewIds !== null && !taken.viewIds.has(id);
      const moved = own + taken.lines + (afterView ? items : 0);
      if (moved === zLevel) {
        return;
      }
      if (afterView) {
        chart.overrideOverlay({ id, zLevel: HOVERED_Z_LEVEL });
      }
      chart.overrideOverlay({ id, zLevel: moved });
    });
  });
}

/**
 * The items of a layer's first effect, and whether other items came since
 * (`isFirstArrival`).
 */
export type FirstArrival<T extends object> = { items: T | null; over: boolean };

export function createFirstArrival<T extends object>(): FirstArrival<T> {
  return { items: null, over: false };
}

/**
 * Records the items of one run of a layer's effect: true while they are the items of its first
 * run and no other items came in between. A run again with the same items (StrictMode runs
 * effects twice) still gets true; once other items came, every run gets false, the first
 * items again included.
 */
export function isFirstArrival<T extends object>(
  arrival: FirstArrival<T>,
  items: T
): boolean {
  if (arrival.items === null) {
    arrival.items = items;
  } else if (arrival.items !== items) {
    arrival.over = true;
  }
  return !arrival.over;
}

/** Which part of a z-level slot a layer's overlays take (`arrivalZLevels`). */
export type ZLevelBand = "lower" | "upper";

/**
 * The z-levels of `items` (key → z-level). An item keeps the z-level its key got when it first
 * reached the chart (`previous`). New ones get z-levels just below `overlayCount`, the number of
 * overlays in the pane, which klinecharts gives the next overlay it creates, in their `index`
 * order: in the lower half of the slot below it or in the upper half (`band`), so the layer
 * of the upper band stacks above that of the lower band when both arrive with the same count.
 * An item thus stacks above every overlay created before it reached the chart and below every
 * overlay created after, whenever a scroll draws it.
 */
export function arrivalZLevels(
  items: readonly { readonly key: string; readonly index: number }[],
  previous: ReadonlyMap<string, number>,
  overlayCount: number,
  band: ZLevelBand
): Map<string, number> {
  const base = overlayCount - 1 + (band === "upper" ? 0.5 : 0);
  const zLevels = new Map<string, number>();
  items.forEach((item) => {
    zLevels.set(
      item.key,
      previous.get(item.key) ??
        base + (0.5 * (item.index + 1)) / (items.length + 1)
    );
  });
  return zLevels;
}
