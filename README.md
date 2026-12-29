# ltx-lab

Public monorepo for the LivTorgEx charting and browser-backtest stack:

| Package                    | Path                       | What it is                                                                                                                                                                     |
| -------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@ltx-lab/ta`              | `packages/ta`              | Technical-analysis library in pure TypeScript: indicator classes and bar types. No runtime dependencies, no DOM, no React, no klinecharts.                                     |
| `@ltx-lab/engine`          | `packages/engine`          | QuantFlow language, runtime, `ta.*` bindings and bot-program runner in pure TypeScript. Uses `@ltx-lab/ta`. No runtime dependencies, no DOM, no React.                         |
| `@ltx-lab/backtest`        | `packages/backtest`        | Browser backtest runner (Web Worker) that executes QuantFlow bot programs on candles. Uses `@ltx-lab/engine` and `@ltx-lab/ta`.                                                |
| `@ltx-lab/chart`           | `packages/chart`           | KLineChart React components, indicators and overlays. Indicator math from `@ltx-lab/ta`.                                                                                       |
| `@ltx-lab/provider-client` | `packages/provider-client` | Catalog-driven public WebSocket client for LivTorgEx provider APIs: public trades (with the market-data proxy fallback) and the order book. No runtime dependencies, no React. |

The browser engine is an independent TypeScript implementation. It accepts the
same QuantFlow programs as live bots (same grammar, annotations and function
names), so a program moves between the browser and a live bot unchanged.
Results can differ from the server backtest.

## Using the packages

The packages ship TypeScript source; consumers compile it themselves (for
example via Next.js `transpilePackages`, or the Vite config).

Install them with pnpm as git subdirectory dependencies, all at the same ref:

```json
{
  "@ltx-lab/chart": "github:LivTorgEx/ltx-lab#main::path:packages/chart",
  "@ltx-lab/ta": "github:LivTorgEx/ltx-lab#main::path:packages/ta",
  "@ltx-lab/engine": "github:LivTorgEx/ltx-lab#main::path:packages/engine",
  "@ltx-lab/backtest": "github:LivTorgEx/ltx-lab#main::path:packages/backtest",
  "@ltx-lab/provider-client": "github:LivTorgEx/ltx-lab#main::path:packages/provider-client"
}
```

Workspace packages are peer dependencies of the packages that use them, so add
them next to each other: `@ltx-lab/chart` needs `@ltx-lab/backtest` and
`@ltx-lab/ta`; `@ltx-lab/engine` needs `@ltx-lab/ta`; `@ltx-lab/backtest`
needs `@ltx-lab/engine` and `@ltx-lab/ta`. `@ltx-lab/provider-client` needs
no other `@ltx-lab` package.

### Chart tools

`KLineChart` and its wrappers (`KLineChartBacktest`, `KLineChartBot`,
`KLineChartPosition`, `KLineChartSymbol`) take
`features?: Partial<KLineChartFeatures>`, one flag per tool: `drawings`,
`chartType`, `priceScale`, `screenshot`, `compare` and `replay`. A flag that is
left out keeps its preset value:

| Preset                    | On                                                                  | Used as                                     |
| ------------------------- | ------------------------------------------------------------------- | ------------------------------------------- |
| `CHART_FEATURES_FULL`     | every tool                                                          | trade page                                  |
| `CHART_FEATURES_BACKTEST` | drawings, chart type, price scale, screenshot; replay with a source | default of `KLineChartBacktest`             |
| `CHART_FEATURES_MINIMAL`  | drawings, chart type, price scale, screenshot                       | default of the other charts (no `features`) |

Replay runs only on a chart with a replay source (a browser backtest run, see
below). Hotkeys work on the active chart only: the last one pressed or focused.

Requirements of the consumer:

- **Screenshot outcome (optional).** The chart shows no notifications of its
  own. The screenshot menu is on in every preset and reports each download or
  copy through `onScreenshot` (on `KLineChart` and every wrapper) as a
  `ChartScreenshotOutcome`: `{ kind: "saved" | "copied", message }` or
  `{ kind: "failed", message, error }` (`error` is the error's text, or
  `null`). The consumer shows `message` with its own notifications. Without
  `onScreenshot` the outcome is not shown.
- **Drawing storage (optional).** Drawings are saved per exact symbol key
  through `KLineChartDataAdapter.drawingStorage` (`ChartDrawingStorage`:
  `load`, `upsert`, `remove` and optional `subscribe`). Without it they stay in
  the browser's `localStorage` under `ltx-chart:drawings:<symbol key>`
  (`browserDrawingStorage`; `createBrowserDrawingStorage(storage, events)` for
  another storage area). Both are exported from `@ltx-lab/chart` and
  `@ltx-lab/chart/data-adapter`.

The drawing toolbar (a header menu on narrow charts) replaces the former
`KLineChartSidePanel`.

### Backtest chart

`KLineChartBacktest` draws server and browser backtest runs from one data
shape, `BacktestRunWithPositionsSchema`: positions with their fills, and
indicators (chart indicator templates, while the chart timeframe equals
theirs; never saved). The chart does not know where a run comes from; each
source converts its result to that shape.
A browser run (`@ltx-lab/backtest` `BacktestResult`) is converted by
`backtestRunFromResult` from `@ltx-lab/chart/data-adapter`. That adapter is
the only chart code that uses `@ltx-lab/backtest`; it runs the backtest replay
projection. `@ltx-lab/backtest` is a required peer dependency of
`@ltx-lab/chart`.

Bar replay of a browser run: the converted run carries a replay source
(`backtestRun.replay`, server runs have none). With the `replay` feature on,
the chart replays the run's bars (`result.candles`) on the run's timeframe and
range (the timeframe picker is locked while a replay runs or its start is
chosen), and each step draws the positions as they stood at the cursor, with
nothing after it (`projectBacktestResultAt` from `@ltx-lab/backtest`).
`onReplayCursor` reports the cursor, so result views can show the figures at
the cursor; it is `null` when no replay runs. `backtestBarsFromResult(result)` gives the run's
bars as chart bars.

```tsx
import { projectBacktestResultAt } from "@ltx-lab/backtest";
import { KLineChartBacktest } from "@ltx-lab/chart";
import { backtestRunFromResult } from "@ltx-lab/chart/data-adapter";

// Convert once per result: a new run object redraws every layer and reloads
// a running replay.
const backtestRun = useMemo(() => backtestRunFromResult(result), [result]);
const [cursor, setCursor] = useState<number | null>(null);
// The result views show the run at the replay cursor.
const shown = useMemo(
  () => (cursor === null ? result : projectBacktestResultAt(result, cursor)),
  [result, cursor]
);

<KLineChartBacktest
  backtestRun={backtestRun}
  supportedTimeframes={supportedTimeframes}
  onReplayCursor={setCursor}
/>;
```

The same layers can be drawn over a live chart: `KLineChart backtestRun`
mounts them (`KLineChartBacktest` passes its run there). Unlike `children`,
they stay while a bar replay runs. `KLineChart onViewChange` reports the
chart's `ChartViewState` (`{ timeframe, replay }`: the timeframe in seconds
and whether a bar replay is being started or runs) on mount and on every
change.

### Compare symbols

The compare tool draws up to 5 other symbols over the chart in percent. It
lists the symbols of the data adapter's `loadSymbols` and loads their bars with
`loadBars` (and `subscribeTrade` while the chart is live). The symbol picker
and the legend need three optional `SymbolType` fields that the consumer's
`loadSymbols` fills; the chart never parses symbol keys to get them:

| Field                  | Content                                                                    | Without it                         |
| ---------------------- | -------------------------------------------------------------------------- | ---------------------------------- |
| `provider`             | `{ value, label }` of the symbol's API provider (for example id and name)  | the symbol is listed under "Other" |
| `inst_type`            | `{ value, label }` of the instrument type (for example code and label)     | the symbol is listed under "Other" |
| `supported_timeframes` | kline timeframes (seconds) the provider supports for the symbol            | every timeframe is requested       |

A compare on a timeframe missing from `supported_timeframes` is not loaded and
its legend entry says so; one that loads no bars says "No data in range".
`market_data_symbol_key` is used for the bars when it is set, as for the
chart's own symbol.

## Development

Requirements: Node.js 20 or later and pnpm 12 (`packageManager` in
`package.json`).

```bash
pnpm install          # workspace install (approves the esbuild build for tsx)
pnpm run lint         # ESLint over packages/*/src, zero warnings
pnpm run typecheck    # tsc per package, plus the consumer-settings check
pnpm run test         # node:test suites of every package (through tsx)
```

Per package (run inside `packages/<name>`):

```bash
pnpm run typecheck
pnpm run test         # node --import tsx --test ../../scripts/run-tests.ts
```

### Conventions

- Tests use `node:test` and `node:assert/strict` and sit next to the code as
  `*.test.ts`. `scripts/run-tests.ts` collects every `src/**/*.test.ts` of the
  package it runs in.
- Relative imports are extensionless.
- `packages/ta`, `packages/engine`, `packages/backtest` and the chart files
  listed in `eslint.config.mjs` follow strict typing: no `any`, no `unknown`, no type assertions except `as const`, no
  non-null assertions; discriminated unions are switched exhaustively with
  `assertNever`.
- TA, engine and backtest stay compatible with consumer compiler settings
  (`tsconfig.consumer.json`: target ES2017, `strict`, `isolatedModules`), so no
  bigint literals and `export type` for type re-exports.
- No exchange names or real exchange symbol keys in code, tests or fixtures.

## License

MIT, see [LICENSE](LICENSE).
