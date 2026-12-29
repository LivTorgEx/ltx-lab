// Test setup of the chart package (its `test` script imports it before the tests):
//   node --import tsx --import ../../scripts/test-window.ts --test ../../scripts/run-tests.ts
// klinecharts reads `window.navigator` while it loads, and Node has no `window`. This
// minimal `window` lets the tests import it; the tests draw on no real canvas.
if (!("window" in globalThis)) {
  Object.defineProperty(globalThis, "window", {
    value: { navigator: { userAgent: "node" }, devicePixelRatio: 1 },
    configurable: true,
    writable: true,
  });
}
