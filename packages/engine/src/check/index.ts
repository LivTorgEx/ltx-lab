export { checkFail, checkOk } from "./result";
export type { CheckError, CheckResult } from "./result";
export { NO_LOCATIONS, ProgramLocations, locateProgram } from "./locate";
export type { LocatedNode } from "./locate";
export {
  collectNamedTypes,
  schemaEquals,
  schemaMatches,
  typeMatchesSchema,
  validateLiteral,
  validateSchemaValue,
} from "./schema";
export type {
  ArraySchema,
  FieldSchema,
  FieldSchemaType,
  NamedTypes,
  ObjectSchema,
  ScalarSchema,
} from "./schema";
export {
  expressionType,
  isFloatFunction,
  isNumericType,
  validateOperatorTypes,
} from "./types";
export type { ExpressionType, VariableTypes } from "./types";
export { validateExpression } from "./structs";
export { declaredStructs, returnStruct, structSchema } from "./declarations";
export type { DeclaredField, DeclaredStruct } from "./declarations";
export { analyzeProgram, checkProgram, validateTypes } from "./program";
export type { CheckedProgram } from "./program";
