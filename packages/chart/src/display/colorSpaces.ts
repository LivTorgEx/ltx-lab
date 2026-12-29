/** sRGB channels, 0–255. */
export type Rgb = { red: number; green: number; blue: number };

type Vector = readonly [number, number, number];
type Matrix = readonly [Vector, Vector, Vector];

function multiply(matrix: Matrix, [x, y, z]: Vector): Vector {
  const row = ([a, b, c]: Vector) => a * x + b * y + c * z;
  return [row(matrix[0]), row(matrix[1]), row(matrix[2])];
}

/** OKLab to cube-root LMS, and LMS to linear sRGB (CSS Color 4, OKLab). */
const OKLAB_TO_LMS: Matrix = [
  [1, 0.3963377774, 0.2158037573],
  [1, -0.1055613458, -0.0638541728],
  [1, -0.0894841775, -1.291485548],
];
const LMS_TO_LINEAR_SRGB: Matrix = [
  [4.0767416621, -3.3077115913, 0.2309699292],
  [-1.2684380046, 2.6097574011, -0.3413193965],
  [-0.0041960863, -0.7034186147, 1.707614701],
];

/** CIE XYZ (D50) to XYZ (D65), Bradford, and XYZ (D65) to linear sRGB (CSS Color 4). */
const D50_TO_D65: Matrix = [
  [0.9554734527042182, -0.023098536874261423, 0.0632593086610217],
  [-0.028369706963208136, 1.0099954580058226, 0.021041398966943008],
  [0.012314001688319899, -0.020507696433477912, 1.3303659366080753],
];
const XYZ_D65_TO_LINEAR_SRGB: Matrix = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];

/** The D50 white point of `lab()` and `lch()`. */
const D50_WHITE: Vector = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585];

const LAB_EPSILON = 216 / 24389;
const LAB_KAPPA = 24389 / 27;

function oklabToLinearSrgb(lab: Vector): Vector {
  const [l, m, s] = multiply(OKLAB_TO_LMS, lab);
  return multiply(LMS_TO_LINEAR_SRGB, [l ** 3, m ** 3, s ** 3]);
}

function labToLinearSrgb([lightness, a, b]: Vector): Vector {
  const fy = (lightness + 16) / 116;
  const inverse = (f: number) =>
    f ** 3 > LAB_EPSILON ? f ** 3 : (116 * f - 16) / LAB_KAPPA;
  const xyz: Vector = [
    inverse(fy + a / 500) * D50_WHITE[0],
    lightness > LAB_KAPPA * LAB_EPSILON ? fy ** 3 : lightness / LAB_KAPPA,
    inverse(fy - b / 200) * D50_WHITE[2],
  ];
  return multiply(XYZ_D65_TO_LINEAR_SRGB, multiply(D50_TO_D65, xyz));
}

/** Polar `(lightness, chroma, hue in degrees)` to rectangular `(lightness, a, b)`. */
function fromPolar([lightness, chroma, hue]: Vector): Vector {
  const radians = (hue * Math.PI) / 180;
  return [lightness, chroma * Math.cos(radians), chroma * Math.sin(radians)];
}

/** Linear sRGB light to the gamma-encoded sRGB value. */
function encode([red, green, blue]: Vector): Vector {
  const channel = (linear: number) => {
    const magnitude = Math.abs(linear);
    return (
      Math.sign(linear) *
      (magnitude <= 0.0031308
        ? 12.92 * magnitude
        : 1.055 * magnitude ** (1 / 2.4) - 0.055)
    );
  };
  return [channel(red), channel(green), channel(blue)];
}

/** What `100%` of a component is, or `"hue"` for an angle. */
type ComponentKind = number | "hue";

type ColorFunction = {
  components: readonly [ComponentKind, ComponentKind, ComponentKind];
  /** The gamma-encoded sRGB values 0–1 of the components. */
  toSrgb: (values: Vector) => Vector;
};

/**
 * The colour functions a browser returns from `getComputedStyle` besides `rgb()`: Tailwind v4
 * colours are `oklch()`, `color-mix(in oklab | lab | srgb, …)` computes to `oklab()`, `lab()`
 * or `color(srgb …)`; `lch()` and `color(srgb-linear …)` follow the same rules. Keyed by the
 * function name, or by the colour space of `color()`.
 */
const COLOR_FUNCTIONS: ReadonlyMap<string, ColorFunction> = new Map<
  string,
  ColorFunction
>([
  [
    "oklab",
    {
      components: [1, 0.4, 0.4],
      toSrgb: (values: Vector) => encode(oklabToLinearSrgb(values)),
    },
  ],
  [
    "oklch",
    {
      components: [1, 0.4, "hue"],
      toSrgb: (values: Vector) => encode(oklabToLinearSrgb(fromPolar(values))),
    },
  ],
  [
    "lab",
    {
      components: [100, 125, 125],
      toSrgb: (values: Vector) => encode(labToLinearSrgb(values)),
    },
  ],
  [
    "lch",
    {
      components: [100, 150, "hue"],
      toSrgb: (values: Vector) => encode(labToLinearSrgb(fromPolar(values))),
    },
  ],
  ["srgb", { components: [1, 1, 1], toSrgb: (values: Vector) => values }],
  ["srgb-linear", { components: [1, 1, 1], toSrgb: encode }],
]);

const DEGREES_PER_UNIT: ReadonlyMap<string, number> = new Map<string, number>([
  ["deg", 1],
  ["grad", 0.9],
  ["rad", 180 / Math.PI],
  ["turn", 360],
]);

const COMPONENT =
  /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(%|deg|grad|rad|turn)?$/;

/** A component: a number, a percentage (of `kind`), a hue angle, or `none` (0). */
function componentValue(token: string, kind: ComponentKind): number | null {
  if (token === "none") {
    return 0;
  }
  const match = COMPONENT.exec(token);
  const number = match?.[1];
  const unit = match?.[2];
  if (number === undefined) {
    return null;
  }
  const value = Number(number);
  if (unit === undefined) {
    return value;
  }
  if (unit === "%") {
    return kind === "hue" ? null : (value / 100) * kind;
  }
  const degrees = DEGREES_PER_UNIT.get(unit);
  return kind === "hue" && degrees !== undefined ? value * degrees : null;
}

/** The channel 0–255 of an sRGB value 0–1; outside the sRGB gamut it is clipped. */
function channel(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value * 255)));
}

const FUNCTION = /^(oklab|oklch|lab|lch)\(([^()]*)\)$/;
const PREDEFINED = /^color\(\s*(srgb|srgb-linear)\s+([^()]*)\)$/;

/**
 * The sRGB channels of a CSS Color 4 colour function (`oklab()`, `oklch()`, `lab()`, `lch()`,
 * `color(srgb …)`, `color(srgb-linear …)`), its alpha left out; `null` for any other text.
 */
export function colorFunctionToRgb(color: string): Rgb | null {
  const value = color.trim().toLowerCase();
  const match = FUNCTION.exec(value) ?? PREDEFINED.exec(value);
  const definition = COLOR_FUNCTIONS.get(match?.[1] ?? "");
  const [channels] = (match?.[2] ?? "").split("/");
  const tokens = (channels ?? "").trim().split(/\s+/);
  const [first, second, third] = tokens;
  if (
    definition === undefined ||
    tokens.length !== 3 ||
    first === undefined ||
    second === undefined ||
    third === undefined
  ) {
    return null;
  }
  const [firstKind, secondKind, thirdKind] = definition.components;
  const a = componentValue(first, firstKind);
  const b = componentValue(second, secondKind);
  const c = componentValue(third, thirdKind);
  if (a === null || b === null || c === null) {
    return null;
  }
  const [red, green, blue] = definition.toSrgb([a, b, c]);
  return { red: channel(red), green: channel(green), blue: channel(blue) };
}
