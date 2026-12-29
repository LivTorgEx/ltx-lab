/** The frame and timer callbacks a paint queue runs on. */
export type AfterPaintHost = {
  /** Calls `callback` before the browser paints its next frame. */
  requestFrame: (callback: () => void) => void;
  /** Calls `callback` in a task of its own, as soon as possible. */
  setTimer: (callback: () => void) => void;
};

/** Queues a step; the returned function drops it if it has not run yet. */
export type QueueAfterPaint = (step: () => void) => () => void;

/**
 * A queue of steps that run after painted frames, one step per painted frame, in the order
 * queued. Each step runs in a task of its own: the frame callback comes before the paint, and
 * the timer after it.
 */
export function afterPaintQueue(host: AfterPaintHost): QueueAfterPaint {
  const steps: { run: () => void }[] = [];
  let scheduled = false;

  const schedule = () => {
    scheduled = true;
    host.requestFrame(() => {
      host.setTimer(() => {
        scheduled = false;
        const next = steps.shift();
        if (steps.length > 0) schedule();
        next?.run();
      });
    });
  };

  return (step) => {
    const entry = { run: step };
    steps.push(entry);
    if (!scheduled) schedule();
    return () => {
      const index = steps.indexOf(entry);
      if (index !== -1) steps.splice(index, 1);
    };
  };
}

/**
 * Runs `step` in a task of its own after the browser has painted a frame. Steps that wait at
 * the same time take turns, one per painted frame: two heavy mounts (a chart's run layers, an
 * app's result view) never render in the same task, and each one comes after the frame before
 * it is on screen. Returns a function that drops the step if it has not run yet (an effect's
 * cleanup).
 *
 * A step's state change should be a plain update, not a transition: an update of an external
 * store (a cursor shared between charts, a live price) throws a transition's render away and
 * starts it again, so a transition can wait seconds and then render in one long task.
 */
export const queueAfterPaint: QueueAfterPaint = afterPaintQueue({
  requestFrame: (callback) => {
    requestAnimationFrame(callback);
  },
  setTimer: (callback) => {
    setTimeout(callback, 0);
  },
});
