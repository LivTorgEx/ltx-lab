/**
 * A message the chart asks the app to show (`onNotice`). The chart has no pop-ups of its own;
 * the app shows notices with its own toasts.
 */
export type KLineChartNotice =
  | { kind: "done"; message: string }
  /** `error` is the underlying error text, or `null` when there is none. */
  | { kind: "failed"; message: string; error: string | null }
  /**
   * The chart draws less than it holds or was given (too many filled orders in view, forecast
   * points it could not place); `message` says why, or what shows the rest.
   */
  | { kind: "limit"; message: string };

/** What the drawing storage was doing when it failed. */
export type DrawingStorageOperation =
  | "load"
  | "save"
  | "remove"
  | "templates"
  | "preferences"
  | "image";

/**
 * A drawing storage read or write that failed (`onDrawingStorageError`). The drawings on the
 * chart stay; the app decides how to tell the user.
 */
export type DrawingStorageError = {
  operation: DrawingStorageOperation;
  /** Exact symbol key of the drawings, or `null` for libraries shared by every symbol. */
  symbolKey: string | null;
  /** Text for the user. */
  message: string;
  /** The underlying error text, or `null` when there is none. */
  error: string | null;
  /** The browser storage is full: removing drawings or templates frees space. */
  quotaExceeded: boolean;
};
