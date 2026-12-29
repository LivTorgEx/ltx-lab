import { useEffect, useState, type ReactNode } from "react";

import { queueAfterPaint } from "../utils/afterPaint";

type Props = {
  children: ReactNode;
};

/**
 * Renders `children` once the browser has painted a frame since this mounted, and from then on
 * while it stays mounted: a heavy part mounts in a task of its own after the rest of the chart's
 * render is on screen, instead of in the same task. Only its own state changes, so the parent
 * does not render again for it. Parts that wait at the same time (this chart's run layers, an
 * app's result view) take turns, one per painted frame (`queueAfterPaint`). The mount is a plain
 * update: no store update of that moment (a synced cursor, a live price) can throw its render
 * away and start it again.
 */
export function MountAfterPaint({ children }: Props) {
  const [painted, setPainted] = useState(false);
  useEffect(() => queueAfterPaint(() => setPainted(true)), []);
  return painted ? children : null;
}
