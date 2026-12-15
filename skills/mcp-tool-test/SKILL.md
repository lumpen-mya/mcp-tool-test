---
name: mcp-tool-test
description: Write vitest or jest tests for an MCP server's tools with mcp-tool-test. It connects the official MCP SDK client in-memory or over stdio, snapshots tools/list, asserts call results, isError results and structuredContent with custom matchers, validates arguments against input schemas, and lints tool definitions for agent-readiness. Use when the user asks to test an MCP server, add tests for MCP tools, snapshot tool schemas, check error handling of a tool, test a built or non-JS MCP server over stdio, or review tool descriptions and parameter docs.
---

# mcp-tool-test

Install: `npm i -D mcp-tool-test @modelcontextprotocol/sdk` (Node 20+, ESM).

## 1. Find how the server is built

- If a function or module exports an `McpServer`/`Server` instance, connect **in-memory**. It is fast and needs no build. If the server file calls `server.connect(new StdioServerTransport())` at import time, move server creation into an exported `createServer()` first. Otherwise use stdio.
- If the server is not JS, has only a built binary, or the user wants an end-to-end test, connect over **stdio**: `{ command, args, env, cwd }`.

## 2. Write the test (vitest)

```ts
import { afterAll, beforeAll, expect, it } from "vitest";
import "mcp-tool-test/vitest";                       // matchers + types
import { connectMcp, type McpToolTester } from "mcp-tool-test";
import { createServer } from "../src/server.js";

let mcp: McpToolTester;
beforeAll(async () => { mcp = await connectMcp(createServer); });
// stdio: connectMcp({ command: "node", args: ["dist/index.js"], env: { API_KEY: "test" } })
afterAll(() => mcp.close());

it("tools", async () => {
  await expect(mcp).toHaveTools(["search"]);
  await expect(mcp).toHaveTool("search", { annotations: { readOnlyHint: true } });
  expect(await mcp.toolsSnapshot()).toMatchSnapshot();
  await expect(mcp).toPassToolLint();
  await expect(mcp).toAcceptToolInput("search", { query: "x" });
  await expect(mcp).not.toAcceptToolInput("search", {});
});

it("calls", async () => {
  const r = await mcp.call("search", { query: "x" });
  expect(r).toBeToolSuccess();
  expect(r).toHaveTextContent(/result/);
  expect(r).toHaveStructuredContent({ count: expect.any(Number) });
  await expect(mcp.call("get", { id: -1 })).toBeToolError(/not found/);
});
```

Jest: `setupFilesAfterEnv: ["mcp-tool-test/jest"]`, `transform: {}`, then run with `node --experimental-vm-modules node_modules/jest/bin/jest.js`.

## Rules of thumb

- `await` every matcher whose received value is the tester or a promise.
- `mcp.call()` resolves `isError` results and rejects on protocol errors (unknown tool, invalid params, timeout). `toBeToolError()` accepts both, so pass the promise directly.
- Use `toolsSnapshot({ fields: ["name", "inputSchema"] })` to keep snapshots small. It drops `$schema` and `_meta` so snapshots do not change when the SDK or zod version changes.
- Write one test per tool behaviour: a happy path, an invalid input, and a not-found or upstream failure. Use `env` to point the server at fakes. Do not hit real APIs.
- `toPassToolLint()` fails on errors only. Report its warnings to the user (missing parameter descriptions, short descriptions, non-portable names), or use `{ strict: true }`. To silence one rule: `{ rules: { "param-untyped": "off" } }`.
- Stdio connect failures include the server's stderr tail. Read it before changing the test.
- `mcp.client` is the raw SDK `Client`, for resources and prompts.
