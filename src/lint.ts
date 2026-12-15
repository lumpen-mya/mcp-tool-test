import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { compileSchema } from "./schema.js";

export type LintRule =
  | "name-format"
  | "name-portable"
  | "duplicate-name"
  | "missing-description"
  | "short-description"
  | "schema-not-object"
  | "invalid-schema"
  | "required-not-defined"
  | "param-missing-description"
  | "param-untyped";

export type Severity = "error" | "warn" | "off";

export interface LintIssue {
  tool: string;
  rule: LintRule;
  severity: Exclude<Severity, "off">;
  message: string;
}

export interface LintOptions {
  /** Override severities per rule. */
  rules?: Partial<Record<LintRule, Severity>>;
  /** Minimum tool description length for `short-description`. Default 20. */
  minDescriptionLength?: number;
  /** `toPassToolLint()` fails on warnings too when true. Default false. */
  strict?: boolean;
}

export const defaultSeverity: Record<LintRule, Exclude<Severity, "off">> = {
  "name-format": "error",
  "name-portable": "warn",
  "duplicate-name": "error",
  "missing-description": "error",
  "short-description": "warn",
  "schema-not-object": "error",
  "invalid-schema": "error",
  "required-not-defined": "error",
  "param-missing-description": "warn",
  "param-untyped": "warn",
};

// MCP spec (2025-11-25): 1–128 chars of A-Z a-z 0-9 _ - .
const SPEC_NAME = /^[A-Za-z0-9_.-]{1,128}$/;
// Stricter form many model APIs and clients accept for function names.
const PORTABLE_NAME = /^[A-Za-z0-9_-]{1,64}$/;
const TYPE_KEYS = ["type", "enum", "const", "anyOf", "oneOf", "allOf", "$ref", "not"];

/**
 * Check tool definitions for problems that make agents pick or call a tool wrongly:
 * missing descriptions, undocumented parameters, invalid schemas, non-portable names.
 */
export function lintTools(tools: Tool[], options: LintOptions = {}): LintIssue[] {
  const issues: LintIssue[] = [];
  const minLen = options.minDescriptionLength ?? 20;
  const add = (tool: string, rule: LintRule, message: string) => {
    const severity = options.rules?.[rule] ?? defaultSeverity[rule];
    if (severity !== "off") issues.push({ tool, rule, severity, message });
  };

  const seen = new Set<string>();
  for (const tool of tools) {
    const name = tool.name;
    if (seen.has(name)) add(name, "duplicate-name", `tool name "${name}" is listed more than once`);
    seen.add(name);

    if (!SPEC_NAME.test(name)) {
      add(name, "name-format", `name must be 1-128 chars of A-Z a-z 0-9 _ - . (MCP spec)`);
    } else if (!PORTABLE_NAME.test(name)) {
      add(name, "name-portable", `name is valid MCP but some clients only accept ^[A-Za-z0-9_-]{1,64}$`);
    }

    const desc = tool.description?.trim() ?? "";
    if (!desc) add(name, "missing-description", "no description: agents cannot tell when to call this tool");
    else if (desc.length < minLen) add(name, "short-description", `description is ${desc.length} chars (< ${minLen}); say what it does and when to use it`);

    const schema = tool.inputSchema as Record<string, unknown> | undefined;
    if (!schema || schema.type !== "object") {
      add(name, "schema-not-object", `inputSchema.type must be "object"`);
      continue;
    }
    try {
      compileSchema(schema);
    } catch (err) {
      add(name, "invalid-schema", `inputSchema does not compile: ${(err as Error).message}`);
    }

    const props = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
    const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
    for (const key of required) {
      if (!(key in props)) add(name, "required-not-defined", `"${key}" is required but not in properties`);
    }
    for (const [key, prop] of Object.entries(props)) {
      if (!prop || typeof prop !== "object") continue;
      if (!(typeof prop.description === "string" && prop.description.trim())) {
        add(name, "param-missing-description", `parameter "${key}" has no description`);
      }
      if (!TYPE_KEYS.some((k) => k in prop)) {
        add(name, "param-untyped", `parameter "${key}" has no type (accepts anything)`);
      }
    }
  }
  return issues;
}

export function formatLintIssues(issues: LintIssue[]): string {
  return issues.map((i) => `  ${i.severity === "error" ? "✖" : "⚠"} ${i.tool}: ${i.message} [${i.rule}]`).join("\n");
}
