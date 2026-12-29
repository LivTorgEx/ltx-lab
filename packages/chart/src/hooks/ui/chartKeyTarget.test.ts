import assert from "node:assert/strict";
import { test } from "node:test";

import { keyReachesChart, type KeyTargetNode } from "./chartKeyTarget";

/**
 * An element with a tag and a role inside its parent. `closest` reads the selector list the
 * way the DOM does for tag names and `[role="…"]`.
 */
class FakeElement implements KeyTargetNode<FakeElement> {
  constructor(
    readonly tag: string,
    readonly role: string | null = null,
    readonly parent: FakeElement | null = null
  ) {}

  private matches(selectors: string): boolean {
    return selectors.split(",").some((part) => {
      const selector = part.trim();
      const role = /^\[role="([^"]+)"\]$/.exec(selector)?.[1];
      return role === undefined ? selector === this.tag : role === this.role;
    });
  }

  closest(selectors: string): FakeElement | null {
    return this.matches(selectors)
      ? this
      : (this.parent?.closest(selectors) ?? null);
  }

  contains(other: FakeElement | null): boolean {
    return other !== null && (other === this || this.contains(other.parent));
  }
}

function child(
  parent: FakeElement,
  tag: string,
  role: string | null = null
): FakeElement {
  return new FakeElement(tag, role, parent);
}

const body = new FakeElement("body");
const card = child(body, "div");
const chartRoot = child(card, "div");
const toolbar = child(card, "div", "toolbar");
const toolbarButton = child(toolbar, "button");

test("keys on the page, the chart or its toolbars reach the chart", () => {
  assert.equal(keyReachesChart(null, chartRoot), true);
  assert.equal(keyReachesChart(body, chartRoot), true);
  assert.equal(keyReachesChart(chartRoot, chartRoot), true);
  assert.equal(keyReachesChart(toolbarButton, chartRoot), true);
});

test("keys in a dialog, a popover, a menu or an option list stay there", () => {
  // The drawing template name dialog: Delete or Esc on its Cancel button.
  const dialog = child(body, "dialog");
  const cancel = child(child(dialog, "div"), "button");
  assert.equal(keyReachesChart(cancel, chartRoot), false);
  assert.equal(keyReachesChart(dialog, chartRoot), false);

  const popover = child(body, "div", "dialog");
  assert.equal(keyReachesChart(child(popover, "button"), chartRoot), false);
  const confirm = child(body, "div", "alertdialog");
  assert.equal(keyReachesChart(child(confirm, "button"), chartRoot), false);
  const menu = child(body, "div", "menu");
  assert.equal(
    keyReachesChart(child(menu, "div", "menuitem"), chartRoot),
    false
  );
  const list = child(body, "ul", "listbox");
  assert.equal(keyReachesChart(child(list, "li", "option"), chartRoot), false);
  // Without a chart root every such widget keeps its keys.
  assert.equal(keyReachesChart(cancel, null), false);
});

test("a chart shown in a dialog keeps its keys; the chart's own dialogs inside it do not", () => {
  const host = child(body, "dialog");
  const hostedCard = child(host, "div");
  const hostedRoot = child(hostedCard, "div");
  const hostedButton = child(child(hostedCard, "div", "toolbar"), "button");
  assert.equal(keyReachesChart(hostedButton, hostedRoot), true);
  assert.equal(keyReachesChart(hostedRoot, hostedRoot), true);

  // The chart's dialogs portal into the host dialog: they hold no chart.
  const settings = child(host, "dialog");
  assert.equal(keyReachesChart(child(settings, "button"), hostedRoot), false);
  const menu = child(host, "div", "menu");
  assert.equal(keyReachesChart(child(menu, "div"), hostedRoot), false);
});
