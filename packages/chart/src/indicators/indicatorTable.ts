// A Pine `table` drawn on an indicator pane (Performance, Seasonality,
// Technical ratings): rows of coloured cells at a pane position.
import type { Chart } from "klinecharts";

/** One table cell. */
export type IndicatorTableCell = {
  /** Lines split at "\n". */
  text: string;
  background: string;
  /** Opacity of the background; 1 when absent. */
  alpha?: number;
  color: string;
  /** Columns the cell spans (Pine `merge_cells`); 1 when absent. */
  span?: number;
  align?: "left" | "center";
};

export type IndicatorTableOptions = {
  horizontal: "left" | "center" | "right";
  vertical: "top" | "middle" | "bottom";
  /** Table width and height in percent of the pane; 0 fits the text. */
  width: number;
  height: number;
  /** Space between cells in px (Pine `border_width`). */
  gap: number;
  /** Text size in px; the theme's label size when absent. */
  fontSize?: number;
};

const MIN_FONT_SIZE = 6;

function offset(
  space: number,
  size: number,
  position: "left" | "center" | "right" | "top" | "middle" | "bottom"
): number {
  switch (position) {
    case "left":
    case "top":
      return 0;
    case "center":
    case "middle":
      return (space - size) / 2;
    case "right":
    case "bottom":
      return space - size;
  }
}

/**
 * Draws `rows` as a table in a pane of `bounding` size, with the theme's
 * label font. Text that does not fit its cell is drawn smaller (Pine's
 * automatic text size).
 */
export function drawIndicatorTable(
  ctx: CanvasRenderingContext2D,
  chart: Chart,
  bounding: { width: number; height: number },
  rows: readonly (readonly IndicatorTableCell[])[],
  options: IndicatorTableOptions
): void {
  if (rows.length === 0) {
    return;
  }
  const styles = chart.getStyles().crosshair.horizontal.text;
  const fontSize = options.fontSize ?? styles.size;
  const font = (size: number) => `${styles.weight} ${size}px ${styles.family}`;
  const paddingX = styles.paddingLeft + styles.paddingRight;
  const paddingY = styles.paddingTop + styles.paddingBottom;
  const lineHeight = fontSize + 2;
  const columns = Math.max(
    ...rows.map((row) => row.reduce((sum, cell) => sum + (cell.span ?? 1), 0))
  );
  ctx.save();
  ctx.font = font(fontSize);
  const textWidth = (text: string) =>
    Math.max(...text.split("\n").map((line) => ctx.measureText(line).width));
  const naturalWidths = Array.from({ length: columns }, () => 0);
  const naturalHeights = rows.map((row) =>
    Math.max(
      ...row.map((cell) => cell.text.split("\n").length * lineHeight + paddingY)
    )
  );
  rows.forEach((row) => {
    let column = 0;
    row.forEach((cell) => {
      if ((cell.span ?? 1) === 1) {
        naturalWidths[column] = Math.max(
          naturalWidths[column] ?? 0,
          textWidth(cell.text) + paddingX
        );
      }
      column += cell.span ?? 1;
    });
  });
  const gap = options.gap;
  const fixedWidth =
    options.width > 0
      ? Math.max(
          0,
          (bounding.width * options.width) / 100 - gap * (columns + 1)
        ) / columns
      : undefined;
  const fixedHeight =
    options.height > 0
      ? Math.max(
          0,
          (bounding.height * options.height) / 100 - gap * (rows.length + 1)
        ) / rows.length
      : undefined;
  const widths = naturalWidths.map((width) => fixedWidth ?? width);
  const heights = naturalHeights.map((height) => fixedHeight ?? height);
  const totalWidth =
    widths.reduce((sum, width) => sum + width, 0) + gap * (columns + 1);
  const totalHeight =
    heights.reduce((sum, height) => sum + height, 0) + gap * (rows.length + 1);
  const left = offset(bounding.width, totalWidth, options.horizontal);
  let y = offset(bounding.height, totalHeight, options.vertical) + gap;
  rows.forEach((row, rowIndex) => {
    const height = heights[rowIndex] ?? 0;
    let x = left + gap;
    let column = 0;
    row.forEach((cell) => {
      const span = cell.span ?? 1;
      const width =
        widths
          .slice(column, column + span)
          .reduce((sum, value) => sum + value, 0) +
        gap * (span - 1);
      ctx.globalAlpha = cell.alpha ?? 1;
      ctx.fillStyle = cell.background;
      ctx.fillRect(x, y, width, height);
      ctx.globalAlpha = 1;
      const lines = cell.text.split("\n");
      const natural = textWidth(cell.text);
      const fit =
        natural > 0 ? Math.min(1, Math.max(0, width - paddingX) / natural) : 1;
      const heightFit = Math.min(
        1,
        Math.max(0, height - paddingY) / (lines.length * lineHeight)
      );
      const size = Math.max(
        MIN_FONT_SIZE,
        Math.floor(fontSize * Math.min(fit, heightFit))
      );
      ctx.font = font(size);
      ctx.fillStyle = cell.color;
      ctx.textBaseline = "middle";
      const align = cell.align ?? "center";
      ctx.textAlign = align;
      const textX = align === "left" ? x + styles.paddingLeft : x + width / 2;
      const rowHeight = size + 2;
      const top = y + height / 2 - (lines.length * rowHeight) / 2;
      lines.forEach((line, index) => {
        ctx.fillText(line, textX, top + index * rowHeight + rowHeight / 2);
      });
      ctx.font = font(fontSize);
      x += width + gap;
      column += span;
    });
    y += height + gap;
  });
  ctx.restore();
}
