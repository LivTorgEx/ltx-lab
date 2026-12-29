import {
  getFigureClass,
  Indicator,
  KLineData,
  registerIndicator,
} from "klinecharts";
import {
  DirectionalPivotSignal,
  type DirectionalPivotValue,
} from "@ltx-lab/ta";

// A price series: klinecharts gives it the symbol's price precision, and measures the price
// axis width with it.
registerIndicator<DirectionalPivotValue, number>({
  name: "DirectionalPivotSignal",
  calcParams: [12, 5, 2],
  series: "price",
  calc: (
    kLineDataList: KLineData[],
    indicator: Indicator<DirectionalPivotValue, number>
  ) => {
    const [depth, deviation, backstep] = indicator.calcParams as number[];
    const engine = new DirectionalPivotSignal(depth, deviation, backstep);

    const result: DirectionalPivotValue[] = [];

    kLineDataList.forEach((k, idx) => {
      engine.next(k, idx);
      result.push(engine.getState());
    });

    return result;
  },
  draw: ({ ctx, indicator, xAxis, yAxis, chart }) => {
    const { result } = indicator;
    const { from, to } = chart.getVisibleRange();

    if (!result || result.length === 0) {
      return false;
    }

    const FigureText = getFigureClass("text")!;
    const arrowHeight = 8;
    const cornerRadius = 6;
    const verticalGap = 6;
    const paddingX = 10;
    const paddingY = 6;

    // Track direction changes to draw labels
    for (let i = 1; i < result.length; i++) {
      const current = result[i];
      const previous = result[i - 1];

      // Check if direction changed
      if (current.direction !== previous.direction && current.zee2) {
        // Anchor label to the bar where zee2 was set
        const index = current.zee2Index ?? i;
        const price = current.zee2.price;

        // Only draw if in visible range
        if (index >= from && index <= to) {
          const x = xAxis.convertToPixel(index);
          const y = yAxis.convertToPixel(price);

          // Draw label
          const labelText = current.direction > 0 ? "Sell-point" : "Buy-point";
          const bgColor = current.direction > 0 ? "#fc0808" : "#03ff85";

          ctx.save();
          ctx.font = "12px Arial";
          const textWidth = ctx.measureText(labelText).width;
          const rectWidth = textWidth + paddingX * 2;
          const rectHeight = 12 + paddingY * 2; // 12px font height approximation

          const isBuy = current.direction < 0;
          const rectX = x - rectWidth / 2;
          const rectY = isBuy
            ? y + arrowHeight + verticalGap
            : y - rectHeight - arrowHeight - verticalGap;

          // Bubble with rounded corners and pointer
          ctx.beginPath();
          // Top left corner
          ctx.moveTo(rectX + cornerRadius, rectY);
          // Top edge
          ctx.lineTo(rectX + rectWidth - cornerRadius, rectY);
          ctx.quadraticCurveTo(
            rectX + rectWidth,
            rectY,
            rectX + rectWidth,
            rectY + cornerRadius
          );
          // Right edge
          ctx.lineTo(rectX + rectWidth, rectY + rectHeight - cornerRadius);
          ctx.quadraticCurveTo(
            rectX + rectWidth,
            rectY + rectHeight,
            rectX + rectWidth - cornerRadius,
            rectY + rectHeight
          );
          // Bottom edge with arrow for sell (pointing down)
          if (!isBuy) {
            const baseY = rectY + rectHeight;
            ctx.lineTo(x + 8, baseY);
            ctx.lineTo(x, baseY + arrowHeight);
            ctx.lineTo(x - 8, baseY);
          }
          ctx.lineTo(rectX + cornerRadius, rectY + rectHeight);
          ctx.quadraticCurveTo(
            rectX,
            rectY + rectHeight,
            rectX,
            rectY + rectHeight - cornerRadius
          );
          // Left edge
          ctx.lineTo(rectX, rectY + cornerRadius);
          ctx.quadraticCurveTo(rectX, rectY, rectX + cornerRadius, rectY);
          // Top edge with arrow for buy (pointing up)
          if (isBuy) {
            ctx.moveTo(x - 8, rectY);
            ctx.lineTo(x, rectY - arrowHeight);
            ctx.lineTo(x + 8, rectY);
          }
          ctx.closePath();

          ctx.fillStyle = bgColor;
          ctx.fill();

          new FigureText({
            name: "text",
            attrs: {
              x: x,
              y: rectY + rectHeight / 2,
              text: labelText,
              align: "center",
              baseline: "middle",
            },
            styles: {
              color: "#000000",
              size: 12,
              family: "Arial",
            },
          }).draw(ctx);
          ctx.restore();
        }
      }
    }

    return false;
  },
});
