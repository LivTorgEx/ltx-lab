import { registerIndicator } from "klinecharts";
import { BalanceOfPower } from "@ltx-lab/ta";

type BalanceOfPowerValue = { bop?: number };

registerIndicator<BalanceOfPowerValue, number>({
  name: "Balance of power",
  shortName: "Balance of power",
  calcParams: [],
  figures: [{ key: "bop", title: "BOP: ", type: "line" }],
  calc: (dataList) => {
    const balanceOfPower = new BalanceOfPower();
    return dataList.map(
      (bar): BalanceOfPowerValue => ({ bop: balanceOfPower.next(bar) })
    );
  },
});
