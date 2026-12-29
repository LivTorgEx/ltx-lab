import { registerIndicator } from "klinecharts";
import { KlingerOscillator, type KlingerOscillatorOutput } from "@ltx-lab/ta";

/** TradingView's fixed EMA lengths: 34 and 55, signal 13 (no inputs). */
const FAST_LENGTH = 34;
const SLOW_LENGTH = 55;
const SIGNAL_LENGTH = 13;

registerIndicator<KlingerOscillatorOutput, number>({
  name: "Klinger oscillator",
  shortName: "Klinger oscillator",
  series: "volume",
  calcParams: [],
  figures: [
    { key: "kvo", title: "Klinger oscillator: ", type: "line" },
    { key: "signal", title: "Signal: ", type: "line" },
  ],
  calc: (dataList) => {
    const klinger = new KlingerOscillator(
      FAST_LENGTH,
      SLOW_LENGTH,
      SIGNAL_LENGTH
    );
    return dataList.map((bar) => klinger.next(bar));
  },
});
