/**
 * `symbol.*` and `symbols.*` built-ins (Rust
 * `quantflow/src/functions/symbol.rs`).
 *
 * - `symbol.key(provider, symbol, instrument_type)` lowercases (ASCII) and
 *   joins its parts with `#`; `symbol.provider`, `symbol.exchange_symbol` and
 *   `symbol.instrument_type` read one part of a key as written.
 * - `symbol.round_price`, `symbol.round_qty`, `symbol.contract_to_quantity`,
 *   `symbol.min_order_qty`, `symbol.get_target` and `symbols.get_from_base`
 *   (alias `symbol.get_from_base`) read symbol metadata from the host's
 *   `SymbolMetadataResolver`. Without a resolver they fail with the live
 *   "requires symbol metadata" error.
 *
 * Intentional difference from live: live bots build their registry without
 * symbol metadata, so these functions always fail there. The browser passes
 * the run's symbol metadata and they work.
 *
 * Symbol keys are opaque: lookups compare them exactly and never normalise.
 */
import { Decimal } from "../value/decimal";
import { fail, ok } from "../value/result";
import { formatF64 } from "../value/rustFloat";
import {
  NULL_VALUE,
  decimalValue,
  numberFromDecimal,
  stringValue,
  typeName,
} from "../value/value";
import { asciiLowercase, oneArgument, stringArgument } from "./arguments";
import type { RoundingStrategy } from "../value/decimal";
import type { FunctionRegistry } from "../runtime/registry";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

/** Trading metadata of one symbol (decimal fields as in the symbol API). */
export type SymbolMetadata = {
  readonly symbolKey: string;
  /** Null when the symbol has no price tick size. */
  readonly priceTickSize: Decimal | null;
  readonly qtyStepSize: Decimal;
  /** Null when the symbol has no contract size. */
  readonly contractSize: Decimal | null;
  readonly minOrderQty: Decimal | null;
};

/**
 * Symbol metadata the host already holds (Rust `SymbolMetadataResolver`).
 * Each method returns null when there is no match and fails only for an
 * invalid request, such as an ambiguous cross-exchange match.
 */
export interface SymbolMetadataResolver {
  symbol(symbolKey: string): ValueResult<SymbolMetadata | null>;
  /** The unique symbol on another provider with the source's base asset. */
  getFromBase(
    sourceSymbolKey: string,
    providerCode: string,
    instrumentType: string
  ): ValueResult<string | null>;
  /** The unique symbol on another provider with the source's base and quote. */
  getTarget(
    sourceSymbolKey: string,
    providerCode: string,
    instrumentType: string
  ): ValueResult<string | null>;
}

/** One symbol of a `symbolCatalog`. */
export type SymbolListing = SymbolMetadata & {
  /** Catalog routing values of the symbol, compared exactly. */
  readonly providerCode: string;
  readonly instrumentType: string;
  readonly baseAsset: string | null;
  readonly quoteAsset: string | null;
};

/**
 * A resolver over a fixed list of symbols, with the live cache rules:
 * the target provider must differ from the source's, a missing source or
 * target gives null and two matches are an error. A browser run passes the
 * run's symbol; cross-exchange lookups then return null.
 */
export function symbolCatalog(
  listings: readonly SymbolListing[]
): SymbolMetadataResolver {
  const byKey = new Map<string, SymbolListing>();
  for (const listing of listings) {
    byKey.set(listing.symbolKey, listing);
  }
  const findUnique = (
    candidates: readonly SymbolListing[],
    ambiguity: string
  ): ValueResult<string | null> => {
    const [first, second] = candidates;
    if (second !== undefined) {
      return fail(ambiguity);
    }
    return ok(first === undefined ? null : first.symbolKey);
  };
  return {
    symbol: (symbolKey) => ok(byKey.get(symbolKey) ?? null),
    getFromBase: (sourceSymbolKey, providerCode, instrumentType) => {
      const source = byKey.get(sourceSymbolKey);
      if (
        source === undefined ||
        source.baseAsset === null ||
        source.providerCode === providerCode
      ) {
        return ok(null);
      }
      const baseAsset = source.baseAsset;
      return findUnique(
        listings.filter(
          (listing) =>
            listing.providerCode === providerCode &&
            listing.instrumentType === instrumentType &&
            listing.baseAsset === baseAsset
        ),
        `multiple symbols match base asset ${baseAsset} on provider ${providerCode} instrument type ${instrumentType}`
      );
    },
    getTarget: (sourceSymbolKey, providerCode, instrumentType) => {
      const source = byKey.get(sourceSymbolKey);
      if (source === undefined || source.baseAsset === null) {
        return ok(null);
      }
      const quoteAsset = source.quoteAsset;
      if (quoteAsset === null) {
        return fail(`source symbol ${sourceSymbolKey} has no quote asset`);
      }
      if (source.providerCode === providerCode) {
        return ok(null);
      }
      const baseAsset = source.baseAsset;
      return findUnique(
        listings.filter(
          (listing) =>
            listing.providerCode === providerCode &&
            listing.instrumentType === instrumentType &&
            listing.baseAsset === baseAsset &&
            listing.quoteAsset === quoteAsset
        ),
        `multiple symbols match base asset ${baseAsset} and quote asset ${quoteAsset} on provider ${providerCode} instrument type ${instrumentType}`
      );
    },
  };
}

type CrossLookup = "getFromBase" | "getTarget";

export function registerSymbolFunctions(
  registry: FunctionRegistry,
  resolver: SymbolMetadataResolver | null
): void {
  const requireResolver = (
    name: string
  ): ValueResult<SymbolMetadataResolver> =>
    resolver === null ? fail(missingResolverMessage(name)) : ok(resolver);

  const crossLookup =
    (name: string, label: string, lookup: CrossLookup) =>
    (args: readonly Value[]): ValueResult<Value> => {
      const [source, provider, instrumentType] = args;
      if (
        args.length !== 3 ||
        source === undefined ||
        provider === undefined ||
        instrumentType === undefined
      ) {
        return fail(
          `${label} expects a source symbol key, provider code, and instrument type`
        );
      }
      const sourceKey = stringArgument(
        source,
        `${label} ${lookup === "getTarget" ? "source symbol key" : "symbol key"}`
      );
      if (!sourceKey.ok) {
        return sourceKey;
      }
      const providerCode = stringArgument(provider, `${label} provider code`);
      if (!providerCode.ok) {
        return providerCode;
      }
      const type = stringArgument(instrumentType, `${label} instrument type`);
      if (!type.ok) {
        return type;
      }
      if (
        sourceKey.value.length === 0 ||
        providerCode.value.length === 0 ||
        type.value.length === 0
      ) {
        return fail(`${label} arguments must not be empty`);
      }
      const symbols = requireResolver(name);
      if (!symbols.ok) {
        return symbols;
      }
      const found =
        lookup === "getTarget"
          ? symbols.value.getTarget(
              sourceKey.value,
              providerCode.value,
              type.value
            )
          : symbols.value.getFromBase(
              sourceKey.value,
              providerCode.value,
              type.value
            );
      if (!found.ok) {
        return found;
      }
      return ok(found.value === null ? NULL_VALUE : stringValue(found.value));
    };

  registry.register(
    "symbols.get_from_base",
    crossLookup("symbols.get_from_base", "symbols.get_from_base", "getFromBase")
  );
  registry.register(
    "symbol.get_target",
    crossLookup("symbol.get_target", "symbol.get_target", "getTarget")
  );
  registry.register(
    "symbol.get_from_base",
    crossLookup("symbols.get_from_base", "symbols.get_from_base", "getFromBase")
  );

  registry.register("symbol.round_price", (args) =>
    withSymbol(
      "symbol.round_price",
      args,
      resolver,
      (value, symbolKey, metadata) => {
        const tick = metadata.priceTickSize;
        if (tick === null || !tick.isPositive()) {
          return fail(
            `symbol.round_price has no positive price tick size for ${symbolKey}`
          );
        }
        return roundToStep(value, tick, "midpoint_away_from_zero");
      }
    )
  );
  registry.register("symbol.round_qty", (args) =>
    withSymbol(
      "symbol.round_qty",
      args,
      resolver,
      (value, _symbolKey, metadata) =>
        roundToStep(value, metadata.qtyStepSize, "to_zero")
    )
  );
  registry.register("symbol.contract_to_quantity", (args) =>
    withSymbol(
      "symbol.contract_to_quantity",
      args,
      resolver,
      (contracts, symbolKey, metadata) => {
        const size = metadata.contractSize;
        if (size === null || !size.isPositive()) {
          return fail(
            `symbol.contract_to_quantity has no positive contract size for ${symbolKey}`
          );
        }
        const quantity = contracts.checkedMul(size);
        return quantity === null
          ? fail(
              "symbol.contract_to_quantity result is outside the supported range"
            )
          : ok(quantity);
      }
    )
  );
  registry.register("symbol.min_order_qty", (args) => {
    const [key] = args;
    if (args.length !== 1 || key === undefined) {
      return fail("symbol.min_order_qty expects a symbol key");
    }
    const symbolKey = stringArgument(key, "symbol.min_order_qty");
    if (!symbolKey.ok) {
      return symbolKey;
    }
    if (symbolKey.value.length === 0) {
      return fail("symbol.min_order_qty symbol key must not be empty");
    }
    const symbols = requireResolver("symbol.min_order_qty");
    if (!symbols.ok) {
      return symbols;
    }
    const metadata = symbols.value.symbol(symbolKey.value);
    if (!metadata.ok) {
      return metadata;
    }
    const minimum = metadata.value?.minOrderQty ?? null;
    return ok(minimum === null ? NULL_VALUE : decimalValue(minimum));
  });

  registry.register("symbol.key", (args) => {
    const [providerArgument, symbolArgument, typeArgument] = args;
    if (
      args.length !== 3 ||
      providerArgument === undefined ||
      symbolArgument === undefined ||
      typeArgument === undefined
    ) {
      return fail("symbol.key expects three arguments");
    }
    const provider = stringArgument(providerArgument, "symbol.key provider");
    if (!provider.ok) {
      return provider;
    }
    const symbol = stringArgument(symbolArgument, "symbol.key symbol");
    if (!symbol.ok) {
      return symbol;
    }
    const instrumentType = stringArgument(
      typeArgument,
      "symbol.key instrument type"
    );
    if (!instrumentType.ok) {
      return instrumentType;
    }
    const parts = [provider.value, symbol.value, instrumentType.value];
    if (parts.some((part) => part.length === 0)) {
      return fail("symbol.key arguments must not be empty");
    }
    if (parts.some((part) => part.includes("#"))) {
      return fail("symbol.key arguments must not contain `#`");
    }
    return ok(stringValue(parts.map(asciiLowercase).join("#")));
  });
  registry.register("symbol.provider", (args) =>
    keyPart("symbol.provider", args, 0)
  );
  registry.register("symbol.exchange_symbol", (args) =>
    keyPart("symbol.exchange_symbol", args, 1)
  );
  registry.register("symbol.instrument_type", (args) =>
    keyPart("symbol.instrument_type", args, 2)
  );
}

/**
 * Shared flow of the metadata functions: `(numeric value, symbol key)`
 * arguments, the symbol's metadata, a decimal result in the argument's
 * numeric type.
 */
function withSymbol(
  name: string,
  args: readonly Value[],
  resolver: SymbolMetadataResolver | null,
  read: (
    value: Decimal,
    symbolKey: string,
    metadata: SymbolMetadata
  ) => ValueResult<Decimal>
): ValueResult<Value> {
  const [original, key] = args;
  if (args.length !== 2 || original === undefined || key === undefined) {
    return fail(`${name} expects a numeric value and a symbol key`);
  }
  const value = decimalArgument(original, name);
  if (!value.ok) {
    return value;
  }
  const symbolKey = stringArgument(key, name);
  if (!symbolKey.ok) {
    return symbolKey;
  }
  if (symbolKey.value.length === 0) {
    return fail(`${name} symbol key must not be empty`);
  }
  if (resolver === null) {
    return fail(missingResolverMessage(name));
  }
  const metadata = resolver.symbol(symbolKey.value);
  if (!metadata.ok) {
    return metadata;
  }
  if (metadata.value === null) {
    return fail(
      `${name} could not find symbol metadata for ${symbolKey.value}`
    );
  }
  const result = read(value.value, symbolKey.value, metadata.value);
  if (!result.ok) {
    return result;
  }
  return ok(
    original.type === "decimal"
      ? decimalValue(result.value)
      : numberFromDecimal(result.value)
  );
}

function missingResolverMessage(name: string): string {
  return `${name} requires symbol metadata in the function context`;
}

/** Rust `symbol.rs` `decimal_argument`: numbers convert through their text. */
function decimalArgument(value: Value, name: string): ValueResult<Decimal> {
  switch (value.type) {
    case "decimal":
      return ok(value.value);
    case "number": {
      const parsed = Decimal.parse(formatF64(value.value));
      return parsed.ok
        ? parsed
        : fail(`${name} numeric value is outside the decimal range`);
    }
    default:
      return fail(
        `${name} expected a number or decimal, got ${typeName(value)}`
      );
  }
}

/** Rust `symbol.rs` `round_to_step`. */
function roundToStep(
  value: Decimal,
  step: Decimal,
  strategy: RoundingStrategy
): ValueResult<Decimal> {
  if (!step.isPositive()) {
    return fail("rounding step must be positive");
  }
  const units = value.checkedDiv(step);
  const rounded =
    units === null ? null : units.roundDp(0, strategy).checkedMul(step);
  return rounded === null
    ? fail("rounded value is outside the supported range")
    : ok(rounded);
}

const KEY_FORMAT_ERROR = "expects a canonical provider#symbol#instrument key";

function keyPart(
  name: string,
  args: readonly Value[],
  index: number
): ValueResult<Value> {
  const argument = oneArgument(name, args);
  if (!argument.ok) {
    return argument;
  }
  const key = stringArgument(argument.value, name);
  if (!key.ok) {
    return key;
  }
  const parts = key.value.split("#");
  if (parts.length > 3) {
    return fail(`${name} ${KEY_FORMAT_ERROR}`);
  }
  const [provider, symbol, instrumentType] = parts;
  if (
    provider === undefined ||
    symbol === undefined ||
    instrumentType === undefined ||
    provider.length === 0 ||
    symbol.length === 0 ||
    instrumentType.length === 0
  ) {
    return fail(`${name} ${KEY_FORMAT_ERROR}`);
  }
  const part = parts[index];
  return part === undefined
    ? fail(`${name} ${KEY_FORMAT_ERROR}`)
    : ok(stringValue(part));
}
