import { registerYAxis } from "klinecharts";

import { INDEXED_AXIS, LOG_AXIS } from "./priceScale";

// Y-axis templates are global in klinecharts: importing this module registers them once.
registerYAxis(LOG_AXIS);
registerYAxis(INDEXED_AXIS);
