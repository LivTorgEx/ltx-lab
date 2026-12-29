/**
 * QuantFlow syntax tree (Rust `ast::expression` and `ast::program`).
 *
 * Every node is a read-only discriminated union member keyed by `kind`.
 * Nodes carry no source offsets, as in Rust; only parse errors do.
 */

/**
 * Type name of the struct that packs named call arguments: `f(a, k=v)` parses
 * as `f(a, $named_arguments{k: v})`.
 */
export const NAMED_ARGUMENTS_TYPE = "$named_arguments";

export type NullLiteral = { readonly kind: "null" };
export type BooleanLiteral = {
  readonly kind: "boolean";
  readonly value: boolean;
};
/** Numeric literals are finite f64 values; there are no decimal literals. */
export type NumberLiteral = { readonly kind: "number"; readonly value: number };
export type StringLiteral = { readonly kind: "string"; readonly value: string };

export type Literal =
  | NullLiteral
  | BooleanLiteral
  | NumberLiteral
  | StringLiteral;

/** `!`/`not` and unary `-`. */
export type UnaryOperator = "not" | "negate";

export type BinaryOperator =
  | "or"
  | "and"
  | "equal"
  | "not_equal"
  | "greater"
  | "greater_equal"
  | "less"
  | "less_equal"
  | "add"
  | "subtract"
  | "multiply"
  | "divide";

export type LiteralExpression = {
  readonly kind: "literal";
  readonly literal: Literal;
};

/** A dotted path token such as `price`, `$.bot.config.margin` or `x-1`. */
export type PathExpression = { readonly kind: "path"; readonly path: string };

export type ArrayExpression = {
  readonly kind: "array";
  readonly items: readonly Expression[];
};

export type CallExpression = {
  readonly kind: "call";
  /** The full callee path, for example `ta.ema` or `math.max`. */
  readonly function: string;
  /**
   * Positional arguments; named arguments follow as one trailing
   * `NAMED_ARGUMENTS_TYPE` struct.
   */
  readonly arguments: readonly Expression[];
};

export type IndexExpression = {
  readonly kind: "index";
  readonly value: Expression;
  readonly index: Expression;
};

export type MemberExpression = {
  readonly kind: "member";
  readonly value: Expression;
  readonly name: string;
};

export type StructLiteralField = {
  readonly name: string;
  readonly value: Expression;
};

/** `Name{field: value, ...}`; fields keep source order. */
export type StructExpression = {
  readonly kind: "struct";
  readonly typeName: string;
  readonly fields: readonly StructLiteralField[];
};

export type UnaryExpression = {
  readonly kind: "unary";
  readonly operator: UnaryOperator;
  readonly operand: Expression;
};

export type BinaryExpression = {
  readonly kind: "binary";
  readonly left: Expression;
  readonly operator: BinaryOperator;
  readonly right: Expression;
};

/** Python-style `valueIfTrue if condition else valueIfFalse`. */
export type ConditionalExpression = {
  readonly kind: "conditional";
  readonly valueIfTrue: Expression;
  readonly condition: Expression;
  readonly valueIfFalse: Expression;
};

export type Expression =
  | LiteralExpression
  | PathExpression
  | ArrayExpression
  | CallExpression
  | IndexExpression
  | MemberExpression
  | StructExpression
  | UnaryExpression
  | BinaryExpression
  | ConditionalExpression;

export type ExpressionKind = Expression["kind"];

export type AnnotationArgument = {
  /** The argument name for `name=value`, otherwise null. */
  readonly name: string | null;
  readonly value: Expression;
};

/** `@name(arguments)`, also used for `// @name(...)` program metadata. */
export type Annotation = {
  readonly name: string;
  readonly arguments: readonly AnnotationArgument[];
};

export type ScalarFieldTypeName = "number" | "decimal" | "boolean" | "string";

/** A struct field type; a trailing `?` makes it nullable. */
export type FieldType =
  | { readonly kind: ScalarFieldTypeName; readonly nullable: boolean }
  | {
      readonly kind: "array";
      readonly items: FieldType;
      readonly nullable: boolean;
    }
  | {
      readonly kind: "struct";
      readonly name: string;
      readonly nullable: boolean;
    };

export type StructField = {
  readonly name: string;
  readonly fieldType: FieldType;
  readonly annotations: readonly Annotation[];
};

/** `struct Name:` with indented `field: type` lines. */
export type StructDefinition = {
  readonly name: string;
  readonly fields: readonly StructField[];
};

export type DeclarationKind = "let" | "const";

export type DeclareStatement = {
  readonly kind: "declare";
  readonly declaration: DeclarationKind;
  readonly name: string;
  readonly value: Expression;
};

export type ExpressionStatement = {
  readonly kind: "expression";
  readonly expression: Expression;
};

/** `a.b.c = value`; the target is a dotted identifier path. */
export type AssignStatement = {
  readonly kind: "assign";
  readonly path: string;
  readonly value: Expression;
};

/** `return value`; a bare `return` returns a null literal. */
export type ReturnStatement = {
  readonly kind: "return";
  readonly value: Expression;
};

export type IfStatement = {
  readonly kind: "if";
  readonly condition: Expression;
  readonly thenBranch: readonly Statement[];
  readonly elseBranch: readonly Statement[] | null;
};

export type ForEachStatement = {
  readonly kind: "for_each";
  readonly variable: string;
  readonly iterable: Expression;
  readonly body: readonly Statement[];
};

export type Statement =
  | DeclareStatement
  | ExpressionStatement
  | AssignStatement
  | ReturnStatement
  | IfStatement
  | ForEachStatement;

export type StatementKind = Statement["kind"];

export type FunctionDefinition = {
  readonly name: string;
  readonly parameters: readonly string[];
  /** Declared struct name from `fn name(...) -> Type:`, otherwise null. */
  readonly returnType: string | null;
  readonly annotations: readonly Annotation[];
  readonly body: readonly Statement[];
};

export type Program = {
  /** `// @name(...)` lines before the first line of code. */
  readonly metadata: readonly Annotation[];
  /** Top-level struct declarations, in source order. */
  readonly structs: readonly StructDefinition[];
  /** Top-level statements, in source order. */
  readonly statements: readonly Statement[];
  readonly functions: readonly FunctionDefinition[];
};
