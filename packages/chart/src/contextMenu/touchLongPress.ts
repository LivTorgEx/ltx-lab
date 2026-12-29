// A touch long press on the chart: one finger held still for the library's long-tap time.

/** How long (ms) a touch is held still before it is a long press: klinecharts' long tap. */
export const LONG_PRESS_MS = 500;

/**
 * How far (px, horizontal plus vertical) a held touch moves before it is no longer held still:
 * klinecharts' tap distance, where its long tap is cancelled and a drag starts.
 */
export const LONG_PRESS_SLOP = 5;

/** What the long press reads of a pointer event. */
export type LongPressPointer = Pick<
  PointerEvent,
  "pointerType" | "isPrimary" | "clientX" | "clientY"
>;

/** A point in viewport (client) coordinates. */
export type LongPressPoint = { x: number; y: number };

/** Starts a timer that runs `run` after `ms`; returns its cancel call. */
export type LongPressTimer = (run: () => void, ms: number) => () => void;

const browserTimer: LongPressTimer = (run, ms) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

/** The pointer events of the chart a long press follows. */
export type TouchLongPress = {
  down: (event: LongPressPointer) => void;
  move: (event: LongPressPointer) => void;
  /** A release or a cancel of the touch, or the end of the listeners: the press ends. */
  end: () => void;
};

/**
 * Follows the chart's touches: `onLongPress` runs with the press point once a single finger
 * has been held less than `LONG_PRESS_SLOP` px from it for `LONG_PRESS_MS`. A move that far,
 * a release, a cancel or a second finger ends the press; a mouse or a pen never starts one.
 */
export function createTouchLongPress(
  onLongPress: (point: LongPressPoint) => void,
  timer: LongPressTimer = browserTimer
): TouchLongPress {
  let pressed: { point: LongPressPoint; cancel: () => void } | null = null;

  const end = () => {
    pressed?.cancel();
    pressed = null;
  };

  return {
    down: (event) => {
      end();
      if (event.pointerType !== "touch" || !event.isPrimary) {
        return;
      }
      const point = { x: event.clientX, y: event.clientY };
      pressed = {
        point,
        cancel: timer(() => {
          pressed = null;
          onLongPress(point);
        }, LONG_PRESS_MS),
      };
    },
    move: (event) => {
      if (pressed === null || event.pointerType !== "touch") {
        return;
      }
      const { point } = pressed;
      if (
        Math.abs(event.clientX - point.x) + Math.abs(event.clientY - point.y) >=
        LONG_PRESS_SLOP
      ) {
        end();
      }
    },
    end,
  };
}
