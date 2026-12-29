import assert from "node:assert/strict";
import { test } from "node:test";

import { colorFunctionToRgb, type Rgb } from "./colorSpaces";

/** Tailwind v4 `gray-950`: the hex fallback of the same build. */
const GRAY_950: Rgb = { red: 3, green: 7, blue: 18 };

test("Tailwind v4 oklch() colours and their lab() fallbacks give the hex the same build ships", () => {
  // The theme text (`--color-gray-950` etc.) and Chrome's computed serialization.
  assert.deepEqual(colorFunctionToRgb("oklch(13% 0.028 261.692)"), GRAY_950);
  assert.deepEqual(colorFunctionToRgb("oklch(0.13 0.028 261.692)"), GRAY_950);
  assert.deepEqual(
    colorFunctionToRgb("lab(1.90334% .278696 -5.48866)"),
    GRAY_950
  );
  assert.deepEqual(
    colorFunctionToRgb("lab(1.90334 0.278696 -5.48866)"),
    GRAY_950
  );
  // gray-900 #101828
  const gray900: Rgb = { red: 16, green: 24, blue: 40 };
  assert.deepEqual(colorFunctionToRgb("oklch(21% 0.034 264.665)"), gray900);
  assert.deepEqual(
    colorFunctionToRgb("lab(8.11897% .811279 -12.254)"),
    gray900
  );
});

test("oklab(), lch(), hue angles and an alpha give the same colour", () => {
  assert.deepEqual(
    colorFunctionToRgb("oklab(0.13 -0.004046 -0.027706)"),
    GRAY_950
  );
  assert.deepEqual(
    colorFunctionToRgb("oklab(0.13 -0.004046 -0.027706 / 0.8)"),
    GRAY_950
  );
  assert.deepEqual(
    colorFunctionToRgb("lch(1.90334 5.49573 272.907)"),
    GRAY_950
  );
  assert.deepEqual(
    colorFunctionToRgb("OKLCH(0.13 0.028 261.692deg / 50%)"),
    GRAY_950
  );
  assert.deepEqual(
    colorFunctionToRgb("oklch(0.13 0.028 4.56734rad)"),
    GRAY_950
  );
  assert.deepEqual(
    colorFunctionToRgb("oklch(0.13 0.028 290.769grad)"),
    GRAY_950
  );
  assert.deepEqual(
    colorFunctionToRgb("oklch(0.13 0.028 0.726922turn)"),
    GRAY_950
  );
});

test("white, black, none and color(srgb) convert exactly", () => {
  const white: Rgb = { red: 255, green: 255, blue: 255 };
  const black: Rgb = { red: 0, green: 0, blue: 0 };
  assert.deepEqual(colorFunctionToRgb("lab(100 0 0)"), white);
  assert.deepEqual(colorFunctionToRgb("lch(100% 0 0)"), white);
  assert.deepEqual(colorFunctionToRgb("oklch(1 none none)"), white);
  assert.deepEqual(colorFunctionToRgb("oklab(0 0 0)"), black);
  assert.deepEqual(colorFunctionToRgb("lab(0 0 0)"), black);

  const orange: Rgb = { red: 255, green: 128, blue: 0 };
  assert.deepEqual(colorFunctionToRgb("color(srgb 1 0.5 0 / 0.5)"), orange);
  assert.deepEqual(colorFunctionToRgb("color(srgb 100% 50% 0%)"), orange);
  assert.deepEqual(
    colorFunctionToRgb("color(srgb-linear 1 0.2158605 0)"),
    orange
  );
});

test("a colour outside the sRGB gamut is clipped to whole channels", () => {
  const rgb = colorFunctionToRgb("oklch(0.7 0.4 30)");
  assert.notEqual(rgb, null);
  for (const value of [rgb?.red, rgb?.green, rgb?.blue]) {
    assert.ok(
      value !== undefined &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= 255
    );
  }
  assert.equal(rgb?.red, 255);
});

test("any other text is not a colour function", () => {
  for (const text of [
    "#030712",
    "rgb(3, 7, 18)",
    "var(--background)",
    "oklch(0.13 0.028)",
    "oklch(0.13 0.028 261.692 0.5)",
    "oklch(0.13 0.028 50%)",
    "lab(50 20deg 0)",
    "oklch(a b c)",
    "color(display-p3 1 0 0)",
    "color(1 0 0)",
    "srgb(1 0 0)",
  ]) {
    assert.equal(colorFunctionToRgb(text), null, text);
  }
});
