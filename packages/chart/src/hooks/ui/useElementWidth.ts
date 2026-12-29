import { useLayoutEffect, useState, type RefObject } from "react";

/** Chart container width (px) below which the chart tools use their compact layout. */
export const COMPACT_CHART_WIDTH = 480;

/** Whether a chart container of this width uses the compact layout; unmeasured counts as wide. */
export function isCompactChartWidth(width: number | null): boolean {
  return width !== null && width < COMPACT_CHART_WIDTH;
}

/** Width (px) of the element behind `ref`, kept current on resize; `null` until measured. */
export function useElementWidth(
  ref: RefObject<HTMLElement | null>
): number | null {
  const [width, setWidth] = useState<number | null>(null);

  // Measured before paint, so a narrow container never flashes the wide layout.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }

    const updateWidth = () => {
      setWidth(element.getBoundingClientRect().width);
    };
    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    updateWidth();

    return () => observer.disconnect();
  }, [ref]);

  return width;
}
