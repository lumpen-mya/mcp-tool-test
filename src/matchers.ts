import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import { McpToolTester, resultText } from "./connect.js";
import { formatLintIssues, lintTools, type LintOptions } from "./lint.js";
import { validateArgs } from "./schema.js";

/** Expected shape for `toHaveTool(name, expected)`. Objects match as subsets. */
export interface ToolExpectation {
  title?: unknown;
  description?: unknown;
  inputSchema?: unknown;
  outputSchema?: unknown;
  annotations?: unknown;
}

export interface McpMatchers<R = unknown> {
  /** `tools/list` contains a tool with this name (and, optionally, these fields as a subset). */
  toHaveTool(name: string, expected?: ToolExpectation): R;
  /** `tools/list` contains every one of these names. */
  toHaveTools(names: string[]): R;
  /** Tool definitions pass `lintTools()` (no errors; no warnings either with `strict: true`). */
  toPassToolLint(options?: LintOptions): R;
  /** These arguments validate against the tool's `inputSchema` (checked locally, the tool is not called). */
  toAcceptToolInput(name: string, args: unknown): R;
  /** A `tools/call` result (or promise of one) that is not `isError`. */
  toBeToolSuccess(): R;
  /** A result with `isError: true`, or a rejected call (protocol error). Optionally match the error text. */
  toBeToolError(expected?: string | RegExp): R;
  /** Text content of the result contains the string, or matches the RegExp. */
  toHaveTextContent(expected: string | RegExp): R;
  /** `structuredContent` contains these fields (recursive subset; asymmetric matchers work). */
  toHaveStructuredContent(expected: Record<string, unknown>): R;
}

/** The subset of vitest's / jest's matcher context used here. */
interface Ctx {
  isNot: boolean;
  equals(a: unknown, b: unknown): boolean;
  utils: { printReceived(v: unknown): string; printExpected(v: unknown): string };
}

type Outcome = { pass: boolean; message: () => string };

function isThenable(v: unknown): v is PromiseLike<unknown> {
  return !!v && typeof (v as PromiseLike<unknown>).then === "function";
}

function toolsOf(received: unknown): Tool[] | Promise<Tool[]> {
  if (received instanceof McpToolTester) return received.listTools();
  if (received && typeof (received as McpToolTester).listTools === "function") return (received as McpToolTester).listTools();
  if (Array.isArray(received)) return received as Tool[];
  if (received && Array.isArray((received as { tools?: Tool[] }).tools)) return (received as { tools: Tool[] }).tools;
  throw new TypeError("expected an McpToolTester (from connectMcp), a Tool[] or a tools/list result");
}

/** Run sync when given tools/results directly, async when given a tester or a promise. */
function maybeAsync<T>(received: unknown, load: (r: unknown) => T | Promise<T>, check: (v: T) => Outcome): Outcome | Promise<Outcome> {
  const loaded = load(received);
  return isThenable(loaded) ? Promise.resolve(loaded).then(check) : check(loaded as T);
}

function subset(ctx: Ctx, actual: unknown, expected: unknown): boolean {
  if (expected && typeof expected === "object" && !Array.isArray(expected) && !isAsymmetric(expected)) {
    if (!actual || typeof actual !== "object") return false;
    return Object.entries(expected).every(([k, v]) => subset(ctx, (actual as Record<string, unknown>)[k], v));
  }
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length && expected.every((v, i) => subset(ctx, actual[i], v));
  }
  return ctx.equals(actual, expected);
}

function isAsymmetric(v: object): boolean {
  return typeof (v as { asymmetricMatch?: unknown }).asymmetricMatch === "function";
}

type Settled = { ok: true; result: CallToolResult } | { ok: false; error: Error };

function settle(received: unknown): Settled | Promise<Settled> {
  if (isThenable(received)) {
    return Promise.resolve(received).then(
      (result) => ({ ok: true as const, result: result as CallToolResult }),
      (error) => ({ ok: false as const, error: error instanceof Error ? error : new Error(String(error)) }),
    );
  }
  if (!received || typeof received !== "object" || !("content" in received || "structuredContent" in received)) {
    throw new TypeError("expected a tools/call result (from tester.call()) or a promise of one");
  }
  return { ok: true, result: received as CallToolResult };
}

function maybeAsyncResult(received: unknown, check: (s: Settled) => Outcome): Outcome | Promise<Outcome> {
  const s = settle(received);
  return isThenable(s) ? Promise.resolve(s).then(check) : check(s as Settled);
}

function describeResult(s: Settled): string {
  if (!s.ok) return `call rejected: ${s.error.message}`;
  const text = resultText(s.result);
  return `${s.result.isError ? "isError result" : "success result"}${text ? `: ${JSON.stringify(text.length > 500 ? text.slice(0, 500) + "…" : text)}` : ""}`;
}

function textMatches(text: string, expected: string | RegExp): boolean {
  return typeof expected === "string" ? text.includes(expected) : expected.test(text);
}

export const mcpMatchers = {
  toHaveTool(this: Ctx, received: unknown, name: string, expected?: ToolExpectation) {
    return maybeAsync(received, toolsOf, (tools) => {
      const tool = tools.find((t) => t.name === name);
      const names = tools.map((t) => t.name).join(", ") || "(none)";
      if (!tool) {
        return { pass: false, message: () => `expected server to have tool "${name}"; it has: ${names}` };
      }
      if (expected && !subset(this, tool, expected)) {
        return {
          pass: false,
          message: () =>
            `expected tool "${name}" to match\n  ${this.utils.printExpected(expected)}\nreceived\n  ${this.utils.printReceived(tool)}`,
        };
      }
      return { pass: true, message: () => `expected server not to have tool "${name}"${expected ? " matching the given fields" : ""}` };
    });
  },

  toHaveTools(this: Ctx, received: unknown, names: string[]) {
    return maybeAsync(received, toolsOf, (tools) => {
      const have = new Set(tools.map((t) => t.name));
      const missing = names.filter((n) => !have.has(n));
      return {
        pass: missing.length === 0,
        message: () =>
          missing.length
            ? `expected server to have tools: ${missing.join(", ")} (it has: ${[...have].join(", ") || "(none)"})`
            : `expected server not to have all of: ${names.join(", ")}`,
      };
    });
  },

  toPassToolLint(this: Ctx, received: unknown, options: LintOptions = {}) {
    return maybeAsync(received, toolsOf, (tools) => {
      const issues = lintTools(tools, options);
      const failing = options.strict ? issues : issues.filter((i) => i.severity === "error");
      return {
        pass: failing.length === 0,
        message: () =>
          failing.length
            ? `expected tool definitions to pass lint, found ${failing.length} issue(s):\n${formatLintIssues(failing)}`
            : `expected tool definitions to have lint issues, found none`,
      };
    });
  },

  toAcceptToolInput(this: Ctx, received: unknown, name: string, args: unknown) {
    return maybeAsync(received, toolsOf, (tools) => {
      const tool = tools.find((t) => t.name === name);
      if (!tool) return { pass: false, message: () => `no tool named "${name}"` };
      const { valid, errors } = validateArgs(tool.inputSchema, args);
      return {
        pass: valid,
        message: () =>
          valid
            ? `expected "${name}" to reject ${this.utils.printReceived(args)}, but it matches the input schema`
            : `expected "${name}" to accept ${this.utils.printReceived(args)}: ${errors}`,
      };
    });
  },

  toBeToolSuccess(this: Ctx, received: unknown) {
    return maybeAsyncResult(received, (s) => ({
      pass: s.ok && !s.result.isError,
      message: () => (this.isNot ? `expected a failed call, got ${describeResult(s)}` : `expected a successful call, got ${describeResult(s)}`),
    }));
  },

  toBeToolError(this: Ctx, received: unknown, expected?: string | RegExp) {
    return maybeAsyncResult(received, (s) => {
      const isError = !s.ok || !!s.result.isError;
      const text = !s.ok ? s.error.message : resultText(s.result);
      const pass = isError && (expected === undefined || textMatches(text, expected));
      return {
        pass,
        message: () =>
          this.isNot
            ? `expected not to be a tool error${expected ? ` matching ${String(expected)}` : ""}, got ${describeResult(s)}`
            : `expected a tool error${expected ? ` matching ${String(expected)}` : ""}, got ${describeResult(s)}`,
      };
    });
  },

  toHaveTextContent(this: Ctx, received: unknown, expected: string | RegExp) {
    return maybeAsyncResult(received, (s) => {
      const pass = s.ok && textMatches(resultText(s.result), expected);
      return {
        pass,
        message: () => `expected text content ${this.isNot ? "not " : ""}to ${typeof expected === "string" ? "contain" : "match"} ${String(expected)}, got ${describeResult(s)}`,
      };
    });
  },

  toHaveStructuredContent(this: Ctx, received: unknown, expected: Record<string, unknown>) {
    return maybeAsyncResult(received, (s) => {
      const actual = s.ok ? s.result.structuredContent : undefined;
      const pass = s.ok && subset(this, actual, expected);
      return {
        pass,
        message: () =>
          !s.ok
            ? describeResult(s)
            : `expected structuredContent ${this.isNot ? "not " : ""}to contain\n  ${this.utils.printExpected(expected)}\nreceived\n  ${this.utils.printReceived(actual)}`,
      };
    });
  },
};
