import { getFigureClass, KLineData, registerIndicator } from "klinecharts";
import { ImbalanceIndicator } from "@ltx-lab/ta";

interface ImbalanceOutput {
  index: number;
  high: number;
  low: number;
  backgroundColor: string;
  borderColor: string;
}

registerIndicator({
  name: "Imbalance",
  shortName: "Imbalance",
  series: "price",
  draw: ({ ctx, indicator, xAxis, yAxis, chart }) => {
    const { from, to } = chart.getVisibleRange();
    const defaultStyles = chart.getStyles().indicator;
    const { result } = indicator;
    const FigureRect = getFigureClass("rect")!;

    result
      .filter(({ index }) => index >= from && index <= to)
      .forEach((block) => {
        const x = xAxis.convertToPixel(block.index);
        const y = yAxis.convertToPixel(block.high);
        const height = Math.abs(yAxis.convertToPixel(block.low) - y);
        const width = xAxis.convertToPixel(block.index + 200) - x;

        new FigureRect({
          name: "rect",
          attrs: { x, y, height, width },
          styles: {
            ...defaultStyles.bars[0],
            color: block.backgroundColor,
            borderSize: 20,
            borderStyle: "solid",
            borderColor: block.borderColor,
            borderRadius: 2,
          },
        }).draw(ctx);
      });

    return false;
  },
  calc: (kLineDataList: KLineData[]): ImbalanceOutput[] => {
    const nextImbalance = new ImbalanceIndicator();

    kLineDataList.forEach((kLineData) => {
      nextImbalance.next(kLineData);
    });

    const imbalances = nextImbalance.getImbalances();
    const blocks: ImbalanceOutput[] = [];
    kLineDataList.map((kLineData, idx) => {
      const block = imbalances.find(
        (im) => im.timestamp === kLineData.timestamp
      );
      if (block) {
        blocks.push({
          index: idx,
          high: block.high,
          low: block.low,
          backgroundColor:
            block.type === "Bullish"
              ? "rgba(0,255,0,0.3)"
              : "rgba(255,0,0,0.3)",
          borderColor: block.type === "Bullish" ? "green" : "red",
        });
      }
    });

    return blocks;
  },
});
