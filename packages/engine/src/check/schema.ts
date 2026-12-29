/**
 * Field schemas of declared structs (the `ApiSchema` subset that `struct`
 * declarations produce) and the schema rules of the static checker (Rust
 * `quantflow::validation::schema`) and of the return-value check (Rust
 * `ApiSchema::validate_value`).
 *
 * Every declared field is required; a `?` type makes it nullable. Declared
 * schemas have no enum values and no ranges.
 */
import { assertNever } from "../assertNever";
import { Decimal } from "../value/decimal";
import { typeName } from "../value/value";
import type { Literal } from "../syntax/ast";
import type { Value } from "../value/value";
import type { ExpressionType } from "./types";

type SchemaText = {
  readonly nullable: boolean;
  readonly title: string | null;
  readonly description: string | null;
};

export type ScalarSchema = SchemaText & {
  readonly type: "number" | "decimal" | "boolean" | "string";
};

export type ArraySchema = SchemaText & {
  readonly type: "array";
  readonly items: FieldSchema;
};

/**
 * A struct as an object schema. The title is the struct name; properties are
 * ordered by name (code point order, as the Rust `BTreeMap`).
 */
export type ObjectSchema = SchemaText & {
  readonly type: "object";
  readonly properties: ReadonlyMap<string, FieldSchema>;
};

export type FieldSchema = ScalarSchema | ArraySchema | ObjectSchema;

export type FieldSchemaType = FieldSchema["type"];

/** Titled object schemas by title (struct name). */
export type NamedTypes = ReadonlyMap<string, ObjectSchema>;

/** Rust `ApiSchema` equality. */
export function schemaEquals(left: FieldSchema, right: FieldSchema): boolean {
  if (
    left.nullable !== right.nullable ||
    left.title !== right.title ||
    left.description !== right.description
  ) {
    return false;
  }
  switch (left.type) {
    case "number":
    case "decimal":
    case "boolean":
    case "string":
      return right.type === left.type;
    case "array":
      return right.type === "array" && schemaEquals(left.items, right.items);
    case "object":
      return (
        right.type === "object" &&
        propertiesEqual(left.properties, right.properties)
      );
    default:
      return assertNever(left);
  }
}

function propertiesEqual(
  left: ReadonlyMap<string, FieldSchema>,
  right: ReadonlyMap<string, FieldSchema>
): boolean {
  if (left.size !== right.size) {
    return false;
  }
  for (const [name, schema] of left) {
    const other = right.get(name);
    if (other === undefined || !schemaEquals(schema, other)) {
      return false;
    }
  }
  return true;
}

/**
 * Rust `schema_matches`: two object schemas match when their titles and
 * properties are equal; other schemas never match.
 */
export function schemaMatches(
  actual: FieldSchema,
  expected: FieldSchema
): boolean {
  return (
    actual.type === "object" &&
    expected.type === "object" &&
    actual.title === expected.title &&
    propertiesEqual(actual.properties, expected.properties)
  );
}

/**
 * Rust `collect_named_types`: records every titled object schema (also
 * nested ones). Returns an error text when one title names two different
 * schemas.
 */
export function collectNamedTypes(
  schema: FieldSchema,
  types: Map<string, ObjectSchema>
): string | null {
  switch (schema.type) {
    case "object": {
      if (schema.title !== null) {
        const previous = types.get(schema.title);
        types.set(schema.title, schema);
        if (previous !== undefined && !schemaMatches(previous, schema)) {
          return `schema type name \`${schema.title}\` is ambiguous`;
        }
      }
      for (const property of schema.properties.values()) {
        const problem = collectNamedTypes(property, types);
        if (problem !== null) {
          return problem;
        }
      }
      return null;
    }
    case "array":
      return collectNamedTypes(schema.items, types);
    case "number":
    case "decimal":
    case "boolean":
    case "string":
      return null;
    default:
      return assertNever(schema);
  }
}

/** Rust `type_matches_schema`. */
export function typeMatchesSchema(
  actual: ExpressionType,
  schema: FieldSchema
): boolean {
  return actual === "null" ? schema.nullable : actual === schema.type;
}

/** Rust `validate_literal`; returns an error text or null. */
export function validateLiteral(
  literal: Literal,
  schema: FieldSchema
): string | null {
  if (literal.kind === "null") {
    return schema.nullable ? null : "null is not allowed by this schema";
  }
  return literal.kind === schema.type
    ? null
    : "literal type does not match its declared schema";
}

/**
 * Rust `ApiSchema::validate_value` for declared schemas, at path `$`.
 * Returns the problem text, or null when the value matches. A `decimal`
 * field also accepts a string that parses as a decimal.
 */
export function validateSchemaValue(
  value: Value,
  schema: FieldSchema
): string | null {
  return validateValueAt(value, schema, "$");
}

function validateValueAt(
  value: Value,
  schema: FieldSchema,
  path: string
): string | null {
  if (value.type === "null") {
    return schema.nullable ? null : `${path} cannot be null`;
  }
  if (!matchesType(schema, value)) {
    return `${path} has the wrong type: expected ${schema.type}, got ${typeName(value)}`;
  }
  if (schema.type === "object" && value.type === "object") {
    for (const name of schema.properties.keys()) {
      if (!value.entries.has(name)) {
        return `${path}.${name} is required`;
      }
    }
    for (const [name, property] of value.entries) {
      const propertySchema = schema.properties.get(name);
      if (propertySchema !== undefined) {
        const problem = validateValueAt(
          property,
          propertySchema,
          `${path}.${name}`
        );
        if (problem !== null) {
          return problem;
        }
      }
    }
  }
  if (schema.type === "array" && value.type === "array") {
    for (let index = 0; index < value.items.length; index += 1) {
      const item = value.items[index];
      if (item === undefined) {
        continue;
      }
      const problem = validateValueAt(item, schema.items, `${path}[${index}]`);
      if (problem !== null) {
        return problem;
      }
    }
  }
  return null;
}

function matchesType(schema: FieldSchema, value: Value): boolean {
  switch (schema.type) {
    case "boolean":
      return value.type === "boolean";
    case "number":
      return value.type === "number" || value.type === "bigint";
    case "decimal":
      return (
        value.type === "decimal" ||
        (value.type === "string" && isDecimalText(value.value))
      );
    case "string":
      return value.type === "string";
    case "array":
      return value.type === "array";
    case "object":
      return value.type === "object";
    default:
      return assertNever(schema);
  }
}

/** Rust `Decimal::from_str_exact(text).or_else(from_scientific)`. */
function isDecimalText(text: string): boolean {
  return Decimal.parseExact(text).ok || Decimal.parseScientific(text).ok;
}
