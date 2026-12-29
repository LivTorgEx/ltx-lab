import { registerFigure, type Chart, type FigureTemplate } from "klinecharts";

import { IMAGE_FIGURE_TYPE, type ImageFigureAttrs } from "../drawings/figures";

// ---------------------------------------------------------------------------------------------
// Values loaded in the background (pictures, icon SVGs)
// ---------------------------------------------------------------------------------------------

/** A value that loads in the background. */
export type Settled<Value> =
  | { kind: "loading" }
  | { kind: "ready"; value: Value }
  | { kind: "failed" };

/**
 * Told once when a value it waited for is ready or has failed (a figure drawn without it
 * repaints). One per `key`: a figure that waits again on each paint is told once.
 */
export type SettleListener = { key: string; notify: () => void };

/** Values by key, each loaded once. */
export type BackgroundCache<Value> = {
  /**
   * The value of `key`: the first call starts `load`; while it loads, `listener` (when set)
   * is told once it settles. A failed value stays failed (it is not loaded again).
   */
  get(
    key: string,
    load: () => Promise<Value>,
    listener: SettleListener | null
  ): Settled<Value>;
};

type CacheEntry<Value> = {
  state: Settled<Value>;
  listeners: Map<string, () => void>;
};

export function createBackgroundCache<Value>(): BackgroundCache<Value> {
  const entries = new Map<string, CacheEntry<Value>>();
  const settle = (entry: CacheEntry<Value>, state: Settled<Value>) => {
    entry.state = state;
    const waiting = [...entry.listeners.values()];
    entry.listeners.clear();
    waiting.forEach((notify) => notify());
  };
  return {
    get(key, load, listener) {
      const known = entries.get(key);
      const entry: CacheEntry<Value> = known ?? {
        state: { kind: "loading" },
        listeners: new Map(),
      };
      if (entry.state.kind === "loading" && listener !== null) {
        entry.listeners.set(listener.key, listener.notify);
      }
      if (known === undefined) {
        entries.set(key, entry);
        let loading: Promise<Value>;
        try {
          loading = load();
        } catch {
          // Failed at once: the caller sees it now, so nobody waits to be told.
          entry.state = { kind: "failed" };
          entry.listeners.clear();
          return entry.state;
        }
        loading.then(
          (value) => settle(entry, { kind: "ready", value }),
          () => settle(entry, { kind: "failed" })
        );
      }
      return entry.state;
    },
  };
}

/**
 * Repaints an overlay of `chart` once a value it drew without has settled. Klinecharts 10.1
 * redraws an overlay on every `overrideOverlay` whose data or styles are set (it compares
 * them with a copy taken before the override), and the drawings always have both.
 */
export function overlayRepaint(
  chart: Pick<Chart, "id" | "overrideOverlay">,
  overlayId: string
): SettleListener {
  return {
    key: `${chart.id}:${overlayId}`,
    notify: () => {
      chart.overrideOverlay({ id: overlayId });
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Pictures
// ---------------------------------------------------------------------------------------------

/** A loaded picture and its natural size (px). */
export type LoadedImage<Picture = CanvasImageSource> = {
  image: Picture;
  width: number;
  height: number;
};

/**
 * Loads the picture of a data URL or URL in the browser. A URL is loaded with CORS, so a
 * chart with the picture can still be saved as an image (the canvas is not tainted).
 */
export function loadBrowserImage(source: string): Promise<LoadedImage> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    if (!source.startsWith("data:")) {
      image.crossOrigin = "anonymous";
    }
    image.onload = () =>
      resolve({
        image,
        width: image.naturalWidth,
        height: image.naturalHeight,
      });
    image.onerror = () => reject(new Error("The image could not be loaded."));
    image.src = source;
  });
}

const IMAGES = createBackgroundCache<LoadedImage>();

/**
 * The picture of `source` for the `ltxImage` figures: loaded once per source and shared by
 * every chart. A template asks for it before the figure draws, with the `listener` that
 * repaints its overlay once the picture is ready.
 */
export function chartImage(
  source: string,
  listener: SettleListener | null
): Settled<LoadedImage> {
  return IMAGES.get(source, () => loadBrowserImage(source), listener);
}

/**
 * Attributes of an `ltxImage` figure: the picture's box and opacity, turned by `angle`
 * (radians, clockwise) around the box's centre when set (an icon).
 */
export type ImageFigureAttrsWithAngle = ImageFigureAttrs & { angle?: number };

/** What the image figure draws with; a canvas context fits it. */
export type ImageCanvas<Picture> = {
  globalAlpha: number;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  drawImage(
    image: Picture,
    x: number,
    y: number,
    width: number,
    height: number
  ): void;
};

/** Draws `picture` in the figure's box at its opacity, turned when the figure has an angle. */
export function drawImageFigure<Picture>(
  ctx: ImageCanvas<Picture>,
  attrs: ImageFigureAttrsWithAngle,
  picture: LoadedImage<Picture>
): void {
  ctx.save();
  ctx.globalAlpha *= Math.min(1, Math.max(0, attrs.opacity));
  const angle = attrs.angle ?? 0;
  if (angle === 0) {
    ctx.drawImage(picture.image, attrs.x, attrs.y, attrs.width, attrs.height);
  } else {
    ctx.translate(attrs.x + attrs.width / 2, attrs.y + attrs.height / 2);
    ctx.rotate(angle);
    ctx.drawImage(
      picture.image,
      -attrs.width / 2,
      -attrs.height / 2,
      attrs.width,
      attrs.height
    );
  }
  ctx.restore();
}

/**
 * The picture of an Image or Icon drawing (`IMAGE_FIGURE_TYPE`): the cached picture of its
 * source, nothing while it loads. It takes no pointer events: the drawing's box drawn under
 * it takes them (the Image's frame, the Icon's square). Klinecharts 10.1 hit-tests every
 * figure, one with `ignoreEvent` too, and makes the first one hit the overlay's hover and
 * click figure, whose `ignoreEvent` then blocks the overlay's `onMouseEnter` and `onSelected`:
 * a picture that took the pointer left its drawing without a hover, so a right-click on it
 * opened the chart menu instead of the drawing menu.
 */
export const IMAGE_FIGURE: FigureTemplate<ImageFigureAttrsWithAngle, object> = {
  name: IMAGE_FIGURE_TYPE,
  draw: (ctx, attrs) => {
    const picture = chartImage(attrs.source, null);
    if (picture.kind === "ready") {
      drawImageFigure(ctx, attrs, picture.value);
    }
  },
  checkEventOn: () => false,
};

registerFigure(IMAGE_FIGURE);
