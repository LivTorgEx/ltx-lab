/**
 * `struct` declarations (Rust `quantflow::declarations::declared_structs`,
 * `DeclaredStruct` and `CompiledProgram::return_struct`).
 *
 * Every field is required; a `?` type makes the value nullable.
 * `@title("...")` and `@description("...")` lines describe the next field. A
 * struct-typed field takes the struct name as its title, so `@title` is
 * rejected there. A struct cannot contain itself, directly or through other
 * structs.
 *
 * Nested errors read "struct `A` field `b`: struct `B` field `c`: ...". Live
 * inserts "runtime error: " before each nested part; the browser keeps one
 * plain chain. The offset points at the innermost failing line.
 */
import { assertNever } from "../assertNever";
import { compareCodePoints } from "../value/compare";
import { checkFail, checkOk } from "./result";
import { NO_LOCATIONS } from "./locate";
import type {
  Annotation,
  FieldType,
  Program,
  StructDefinition,
  StructField,
} from "../syntax/ast";
import type { ProgramLocations } from "./locate";
import type { CheckError, CheckResult } from "./result";
import type { FieldSchema, ObjectSchema } from "./schema";

/** One field of a declared struct. */
export type DeclaredField = {
  readonly name: string;
  readonly schema: FieldSchema;
};

/** A `struct Name:` declaration with its field schemas in source order. */
export type DeclaredStruct = {
  readonly name: string;
  readonly fields: readonly DeclaredField[];
};

type FieldText = {
  readonly title: string | null;
  readonly description: string | null;
};

/** Resolves every struct declaration of the program, in source order. */
export function declaredStructs(
  program: Program,
  locations: ProgramLocations = NO_LOCATIONS
): CheckResult<readonly DeclaredStruct[]> {
  const definitions = new Map<string, StructDefinition>();
  for (const definition of program.structs) {
    definitions.set(definition.name, definition);
  }
  const resolver = new StructResolver(definitions, locations);
  const declared: DeclaredStruct[] = [];
  for (const definition of program.structs) {
    const resolved = resolver.resolve(definition, [definition.name]);
    if (!resolved.ok) {
      return resolved;
    }
    declared.push(resolved.value);
  }
  return checkOk(declared);
}

/**
 * The object schema of a struct: titled with the struct name, which makes it
 * available to struct literals such as `Name{field: value}`.
 */
export function structSchema(declared: DeclaredStruct): ObjectSchema {
  return {
    type: "object",
    nullable: false,
    title: declared.name,
    description: null,
    properties: sortedProperties(declared.fields),
  };
}

/** The struct a function declares as its return type (`fn f() -> Name:`). */
export function returnStruct(
  program: Program,
  structs: readonly DeclaredStruct[],
  functionName: string
): DeclaredStruct | null {
  const definition = program.functions.find(
    (candidate) => candidate.name === functionName
  );
  if (definition === undefined || definition.returnType === null) {
    return null;
  }
  const name = definition.returnType;
  return structs.find((declared) => declared.name === name) ?? null;
}

function sortedProperties(
  fields: readonly DeclaredField[]
): ReadonlyMap<string, FieldSchema> {
  const sorted = [...fields].sort((left, right) =>
    compareCodePoints(left.name, right.name)
  );
  const properties = new Map<string, FieldSchema>();
  for (const field of sorted) {
    properties.set(field.name, field.schema);
  }
  return properties;
}

class StructResolver {
  private readonly definitions: ReadonlyMap<string, StructDefinition>;
  private readonly locations: ProgramLocations;

  constructor(
    definitions: ReadonlyMap<string, StructDefinition>,
    locations: ProgramLocations
  ) {
    this.definitions = definitions;
    this.locations = locations;
  }

  /** `visiting` holds the structs being resolved, outermost first. */
  resolve(
    definition: StructDefinition,
    visiting: string[]
  ): CheckResult<DeclaredStruct> {
    const fields: DeclaredField[] = [];
    for (const field of definition.fields) {
      const text = this.fieldText(definition.name, field);
      if (!text.ok) {
        return text;
      }
      const schema = this.fieldSchema(
        field,
        field.fieldType,
        text.value,
        visiting
      );
      if (!schema.ok) {
        return checkFail({
          message: `struct \`${definition.name}\` field \`${field.name}\`: ${schema.error.message}`,
          offset: schema.error.offset,
        });
      }
      fields.push({ name: field.name, schema: schema.value });
    }
    return checkOk({ name: definition.name, fields });
  }

  /** Rust `field_annotations`. */
  private fieldText(
    structName: string,
    field: StructField
  ): CheckResult<FieldText> {
    let title: string | null = null;
    let description: string | null = null;
    for (const annotation of field.annotations) {
      const failure = (message: string): CheckResult<FieldText> =>
        checkFail(this.at(annotation, message));
      const isTitle = annotation.name === "title";
      if (!isTitle && annotation.name !== "description") {
        return failure(
          `struct \`${structName}\` field \`${field.name}\` has unsupported annotation @${annotation.name}; use @title or @description`
        );
      }
      if ((isTitle ? title : description) !== null) {
        return failure(
          `struct \`${structName}\` field \`${field.name}\` repeats @${annotation.name}`
        );
      }
      const argument = annotation.arguments[0];
      if (
        annotation.arguments.length !== 1 ||
        argument === undefined ||
        argument.name !== null ||
        argument.value.kind !== "literal" ||
        argument.value.literal.kind !== "string"
      ) {
        return failure(
          `@${annotation.name} on \`${structName}.${field.name}\` expects one string`
        );
      }
      if (isTitle) {
        title = argument.value.literal.value;
      } else {
        description = argument.value.literal.value;
      }
    }
    return checkOk({ title, description });
  }

  /**
   * Rust `field_schema`. Errors carry the bare problem text; the caller
   * prefixes the struct and field names.
   */
  private fieldSchema(
    field: StructField,
    fieldType: FieldType,
    text: FieldText,
    visiting: string[]
  ): CheckResult<FieldSchema> {
    const nullable = fieldType.nullable;
    switch (fieldType.kind) {
      case "number":
      case "decimal":
      case "boolean":
      case "string":
        return checkOk({ type: fieldType.kind, nullable, ...text });
      case "array": {
        const items = this.fieldSchema(
          field,
          fieldType.items,
          { title: null, description: null },
          visiting
        );
        return items.ok
          ? checkOk({ type: "array", nullable, ...text, items: items.value })
          : items;
      }
      case "struct": {
        if (text.title !== null) {
          return checkFail(
            this.at(
              field,
              "@title cannot rename a struct-typed field; the struct name is its type"
            )
          );
        }
        const definition = this.definitions.get(fieldType.name);
        if (definition === undefined) {
          return checkFail(
            this.at(field, `unknown struct type \`${fieldType.name}\``)
          );
        }
        if (visiting.includes(definition.name)) {
          return checkFail(
            this.at(
              field,
              `struct \`${definition.name}\` cannot contain itself`
            )
          );
        }
        visiting.push(definition.name);
        const nested = this.resolve(definition, visiting);
        visiting.pop();
        if (!nested.ok) {
          return nested;
        }
        const schema = structSchema(nested.value);
        return checkOk({
          type: "object",
          nullable,
          title: schema.title,
          description: text.description,
          properties: schema.properties,
        });
      }
      default:
        return assertNever(fieldType);
    }
  }

  private at(node: Annotation | StructField, message: string): CheckError {
    return { message, offset: this.locations.offsetOf(node) };
  }
}
