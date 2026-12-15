import type {} from "expect";
import { mcpMatchers, type McpMatchers } from "./matchers.js";

const globalExpect = (globalThis as { expect?: { extend?: (m: object) => void } }).expect;
if (!globalExpect?.extend) {
  throw new Error(
    'mcp-tool-test/jest must be loaded inside jest (add it to "setupFilesAfterEnv", or import it in a test file). ' +
      "For other runners, call expect.extend(mcpMatchers) from 'mcp-tool-test'.",
  );
}
globalExpect.extend(mcpMatchers);

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace jest {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface Matchers<R, T = {}> extends McpMatchers<R> {}
  }
}

declare module "expect" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface Matchers<R extends void | Promise<void>, T = unknown> extends McpMatchers<R> {}
}

export * from "./index.js";
