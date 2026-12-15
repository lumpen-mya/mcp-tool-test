import { Ajv, type ValidateFunction, type ErrorObject } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";

const draft07 = new Ajv({ strict: false, allErrors: true, logger: false, validateFormats: false });
const draft2020 = new Ajv2020({ strict: false, allErrors: true, logger: false, validateFormats: false });
const cache = new WeakMap<object, ValidateFunction>();

/** Compile a tool's JSON Schema (draft-07 or 2020-12, picked from `$schema`). Throws if the schema is invalid. */
export function compileSchema(schema: object): ValidateFunction {
  const hit = cache.get(schema);
  if (hit) return hit;
  const dialect = (schema as { $schema?: string }).$schema ?? "";
  const ajv = dialect.includes("2020-12") || dialect.includes("2019-09") ? draft2020 : draft07;
  const fn = ajv.compile(schema);
  cache.set(schema, fn);
  return fn;
}

export function formatSchemaErrors(errors: ErrorObject[] | null | undefined): string {
  return (errors ?? [])
    .map((e) => `${e.instancePath || "(root)"} ${e.message ?? "is invalid"}${e.params && "additionalProperty" in e.params ? ` "${e.params.additionalProperty}"` : ""}`)
    .join("; ");
}

/** Validate tool arguments against an input schema. */
export function validateArgs(schema: object, args: unknown): { valid: boolean; errors: string } {
  const fn = compileSchema(schema);
  const valid = fn(args) as boolean;
  return { valid, errors: valid ? "" : formatSchemaErrors(fn.errors) };
}
