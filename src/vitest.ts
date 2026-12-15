import { expect } from "vitest";
import { mcpMatchers, type McpMatchers } from "./matchers.js";

expect.extend(mcpMatchers);

declare module "vitest" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/no-explicit-any
  interface Matchers<T = any> extends McpMatchers<T> {}
}

export * from "./index.js";
