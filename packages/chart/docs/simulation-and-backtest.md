# Simulation, forecast and backtest

The Simulation runs a bot in the browser over past data and then over a drawn forecast. This page covers where it sits, who can run it, its runs and results, the forecast tool and in-browser backtests in general.

## Decisions on this page

| Decision                                                                                             | Status   |
| ---------------------------------------------------------------------------------------------------- | -------- |
| [Trade page first, same solution on the lead page](#trade-page-first-same-solution-on-the-lead-page) | Accepted |
| [Simulation button](#simulation-button)                                                              | Accepted |
| [Nothing above the chart](#nothing-above-the-chart)                                                  | Accepted |
| [Backtesting tab layout](#backtesting-tab-layout)                                                    | Accepted |
| [Who can run a Simulation](#who-can-run-a-simulation)                                                | Accepted |
| [Run limits](#run-limits)                                                                            | Accepted |
| [In-browser backtests are free and not saved](#in-browser-backtests-are-free-and-not-saved)          | Accepted |
| [Backtest timeframes](#backtest-timeframes)                                                          | Accepted |
| [Approximation note in a tooltip only](#approximation-note-in-a-tooltip-only)                        | Accepted |
| [One run: history, then forecast](#one-run-history-then-forecast)                                    | Accepted |
| [Results follow the Strategy Tester](#results-follow-the-strategy-tester)                            | Accepted |
| [Results summary](#results-summary)                                                                  | Accepted |
| [At most 1000 drawn fills](#at-most-1000-drawn-fills)                                                | Accepted |
| [Forecast only in the Simulation](#forecast-only-in-the-simulation)                                  | Planned  |
| [Forecast bar](#forecast-bar)                                                                        | Planned  |
| [Forecast bars are real candles](#forecast-bars-are-real-candles)                                    | Planned  |
| [Forecast candles load page by page](#forecast-candles-load-page-by-page)                            | Accepted |
| [Placing forecast points](#placing-forecast-points)                                                  | Accepted |
| [Swings, Swing size and Volatility](#swings-swing-size-and-volatility)                               | Planned  |
| [No Seed field](#no-seed-field)                                                                      | Planned  |
| [Editing a forecast path](#editing-a-forecast-path)                                                  | Planned  |

## Placement

### Trade page first, same solution on the lead page

**Status:** Accepted

**Decision:** The Simulation was built on the trade page first. The lead control page uses the same solution.

### Simulation button

**Status:** Accepted

**Decision:** The Simulation button sits directly under the bot's Start. Pressing it again exits the Simulation.

### Nothing above the chart

**Status:** Accepted

**Decision:** Nothing is added above the chart. The start date, Run / Cancel and progress live in the Backtesting tab. That tab exists only while the Simulation is on: next to Bots on the trade page, between Bots and Workflows on the lead page.

### Backtesting tab layout

**Status:** Accepted

**Decision:** The Backtesting tab keeps one line on wider screens: when its result tabs do not fit beside the start date and Run (for example with the bot panel open), the tab row scrolls sideways with scroll arrows. On phones it uses two lines: the start date/time and Run above, the result tabs below (still scrolling sideways if needed). Tabs never fold into a menu.

## Access and limits

### Who can run a Simulation

**Status:** Accepted

**Decision:** The Simulation is available for open-code strategies and for the account's own strategies. Other strategies show the reason next to the button. The account's email must be verified.

### Run limits

**Status:** Accepted

**Decision:** For now, the start date is at most 6 months back. The Backtesting tab shows how much memory the run's data uses.

### In-browser backtests are free and not saved

**Status:** Accepted

**Decision:** In-browser backtests are free and are not saved.

### Backtest timeframes

**Status:** Accepted

**Decision:** The Simulation runs on the timeframe picked in its Backtesting tab: the selected chart's current timeframe or a custom timeframe. Other in-browser backtests run on 1m or 5m candles only.

### Approximation note in a tooltip only

**Status:** Accepted

**Decision:** That an in-browser backtest only approximates the server backtest is said in a tooltip only. No visible note is added.

## Runs and results

### One run: history, then forecast

**Status:** Accepted

**Decision:** One run covers both parts: the bot starts at a past start date, trades the real history up to now, then continues on the drawn forecast. The history and forecast parts are marked separately.

### Results follow the Strategy Tester

**Status:** Accepted

**Decision:** Results follow TradingView's Strategy Tester, with summary, positions and statistics kept apart. They show in the Simulation's Backtesting tab only. Server backtest pages stay as they are.

### Results summary

**Status:** Accepted

**Decision:** The results summary shows Total PnL, Fees and Volume, and hovering Total PnL says how it is calculated. Fees in the results summary and tables are negative amounts.

### At most 1000 drawn fills

**Status:** Accepted

**Decision:** The chart draws at most 1000 filled orders in the visible range. With more in view it shows a message that only 1000 orders can be drawn and that zooming in or a lower timeframe shows them. Lists keep every fill.

## Forecast

### Forecast only in the Simulation

**Status:** Planned — on the lead page.

**Decision:** The forecast exists only inside the Simulation. It never shows on live charts or server backtest charts. The lead control page's Simulation gets the same forecast as the trade page, ported after the trade page passes.

### Forecast bar

**Status:** Planned

**Decision:** While the Simulation is on, a forecast bar is docked under the chart pane, in the replay bar's place and style. It holds the Forecast button (arms the tool, or continues an existing path), Volatility, Swings, Swing size and Clear. These are the same fields as the path's floating toolbar and Settings → Inputs, and they share the same values. The top toolbar gets no new button, and the Forecasting fly-out row stays.

### Forecast bars are real candles

**Status:** Planned

**Decision:** Forecast bars are real candles in the chart data, so the chart scrolls, zooms and shows the crosshair over them like over real candles. The chart draws only the start of the forecast.

### Forecast candles load page by page

**Status:** Accepted

**Decision:** The chart holds the forecast candles page by page as the view reaches them, like real bars. Continue drawing from a far point and Go to a date in the forecast first add the pages up to there. The Simulation run always gets the whole path, and every forecast candle stays reachable.

### Placing forecast points

**Status:** Accepted

**Decision:** A forecast point is placed by a click within about one screen past the last candle; there is no typed point list. While a forecast is shown or being drawn, the chart scrolls a full screen past the last point on every interval.

### Swings, Swing size and Volatility

**Status:** Planned

**Decision:** Swings (a whole number from 0, with no upper limit) and Swing size (5%, 10%, 25%, 50% or 75%) make real up/down swings between drawn points. Volatility is 0, 2, 4, 8 or 16. Each zigzag is about the Swing size: a pullback goes back about that share of the move before it. Every drawn point is still hit exactly.

### No Seed field

**Status:** Planned

**Decision:** The forecast has no Seed field.

**Why:** Seed did nothing; Volatility should be enough.

### Editing a forecast path

**Status:** Planned

**Decision:** A finished forecast path can still be edited: "Continue drawing" from its last point, "Add point" on the line, and "Remove point". A path has no limit on its points or its length into the future; its points are in time order on the 1m grid.

All of this works on touch: a long press on a point or on the line of the path opens its menu (Add point, Remove point and its other rows) instead of the crosshair. A long press anywhere else keeps the crosshair.
