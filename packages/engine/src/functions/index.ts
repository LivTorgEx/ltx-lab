/**
 * QuantFlow built-in functions (Rust `FunctionRegistry::with_builtins` plus
 * `register_input_functions`).
 *
 * `registerBuiltins(registry, host)` registers every namespace: `array`,
 * `boolean`, `decimal`, `number`, `object`, `datetime`, `math`, `str`,
 * `symbol`/`symbols` and the `input` functions. The host supplies the clock
 * for `datetime.now()` (the simulated bar time in a backtest) and the symbol
 * metadata for the `symbol.*` metadata functions.
 */
import { FunctionRegistry } from "../runtime/registry";
import { registerArrayFunctions } from "./array";
import { registerBooleanFunctions } from "./boolean";
import { registerDatetimeFunctions } from "./datetime";
import { registerDecimalFunctions } from "./decimal";
import { registerInputFunctions } from "./inputs";
import { registerMathFunctions } from "./math";
import { registerNumberFunctions } from "./number";
import { registerObjectFunctions } from "./object";
import { registerStringFunctions } from "./string";
import { registerSymbolFunctions } from "./symbol";
import type { DatetimeClock } from "./datetime";
import type { SymbolMetadataResolver } from "./symbol";

export type BuiltinHost = {
  /** Milliseconds returned by `datetime.now()`. */
  readonly now: DatetimeClock;
  /** Symbol metadata, or null to keep the live "requires symbol metadata" error. */
  readonly symbols: SymbolMetadataResolver | null;
};

export function registerBuiltins(
  registry: FunctionRegistry,
  host: BuiltinHost
): void {
  registerArrayFunctions(registry);
  registerBooleanFunctions(registry);
  registerDecimalFunctions(registry);
  registerNumberFunctions(registry);
  registerObjectFunctions(registry);
  registerDatetimeFunctions(registry, host.now);
  registerMathFunctions(registry);
  registerStringFunctions(registry);
  registerSymbolFunctions(registry, host.symbols);
  registerInputFunctions(registry);
}

/** A new registry holding every built-in. */
export function createBuiltinRegistry(host: BuiltinHost): FunctionRegistry {
  const registry = new FunctionRegistry();
  registerBuiltins(registry, host);
  return registry;
}

export { registerArrayFunctions } from "./array";
export { registerBooleanFunctions } from "./boolean";
export { registerDatetimeFunctions } from "./datetime";
export type { DatetimeClock } from "./datetime";
export { registerDecimalFunctions } from "./decimal";
export {
  inputDeclarations,
  inputKindForFunction,
  registerInputFunctions,
  validateInputDefinition,
  validateInputValue,
} from "./inputs";
export type { InputDeclaration, InputKind, InputSchema } from "./inputs";
export { FLOAT_FUNCTION_NAMES, registerMathFunctions } from "./math";
export { parseJsonNumber, registerNumberFunctions } from "./number";
export { registerObjectFunctions } from "./object";
export { codePointCount, registerStringFunctions } from "./string";
export { registerSymbolFunctions, symbolCatalog } from "./symbol";
export type {
  SymbolListing,
  SymbolMetadata,
  SymbolMetadataResolver,
} from "./symbol";
export { formatStrftime } from "./strftime";
export { formatRfc3339, parseRfc3339 } from "./rfc3339";
export type { SecondsFormat } from "./rfc3339";
export {
  dateTimeFromMillis,
  timestampMillis,
  MAX_TIMESTAMP_MILLIS,
  MIN_TIMESTAMP_MILLIS,
} from "./calendar";
export type { UtcDateTime } from "./calendar";
