# mcp-tool-test

Test **your own MCP server's tools** in vitest or jest. It connects the official `@modelcontextprotocol/sdk` client to your server, either in-memory (same process) or over stdio (spawned, any language). You get:

- **`tools/list` snapshots** that stay stable: sorted, `$schema` and `_meta` dropped.
- **Matchers for call results**: success, `isError` / protocol errors, text, `structuredContent`.
- **Schema checks without calling the tool**: does `{ query: "x" }` match the tool's `inputSchema`?
- **Agent-readiness lint**: missing descriptions, undocumented parameters, invalid schemas, and tool names some clients reject. These are the things that make an agent pick the wrong tool or call it wrongly.

```ts
await expect(mcp).toHaveTool("search");
await expect(mcp.call("search", { query: "milk" })).toHaveStructuredContent({ count: 1 });
await expect(mcp.call("get_note", { id: 99 })).toBeToolError(/not found/);
await expect(mcp).toPassToolLint();
```

## When to use

Reach for this package when the task sounds like:

- "Write tests for my MCP server" / "add vitest (or jest) tests for the tools in this MCP server"
- "Make sure `tools/list` doesn't change by accident" / "snapshot the tool schemas"
- "Check that this tool returns an error (not a crash) for bad input"
- "Test the built server binary / a Python MCP server over stdio from my JS test suite"
- "Are my tool descriptions and parameter docs good enough for agents?"

```sh
npm i -D mcp-tool-test @modelcontextprotocol/sdk
```

For coding agents (Claude Code, Codex, Cursor, …), install the agent skill so the agent knows when and how to use it:

```sh
npx skills add lumpen-mya/mcp-tool-test
```

## Quick start (vitest)

```ts
// server.test.ts
import { afterAll, beforeAll, expect, it } from "vitest";
import "mcp-tool-test/vitest"; // registers the matchers + types
import { connectMcp, type McpToolTester } from "mcp-tool-test";
import { createServer } from "./server.js"; // returns an McpServer

let mcp: McpToolTester;
beforeAll(async () => { mcp = await connectMcp(createServer); });
afterAll(() => mcp.close());

it("lists the right tools", async () => {
  await expect(mcp).toHaveTools(["search_notes", "get_note"]);
  expect(await mcp.toolsSnapshot()).toMatchSnapshot();
  await expect(mcp).toPassToolLint();
});

it("searches", async () => {
  const result = await mcp.call("search_notes", { query: "milk" });
  expect(result).toBeToolSuccess();
  expect(result).toHaveTextContent("Groceries");
  expect(result).toHaveStructuredContent({ count: 1, notes: [{ title: "Groceries" }] });
});

it("fails cleanly", async () => {
  await expect(mcp.call("get_note", { id: 99 })).toBeToolError("Note 99 not found");
  await expect(mcp.call("get_note", { id: "x" })).toBeToolError(); // invalid params
  await expect(mcp).not.toAcceptToolInput("search_notes", {});     // schema only, no call
});
```

You can also put `"mcp-tool-test/vitest"` in `setupFiles` instead of importing it in each test file.

## Connect

```ts
connectMcp(server)                         // McpServer or low-level Server instance, in-memory
connectMcp(() => createServer())           // factory: a fresh server per connection
connectMcp({ command: "node", args: ["dist/index.js"], env: { API_KEY: "test" } })  // stdio
connectMcp({ command: "uv", args: ["run", "server.py"], cwd: "../py-server" })     // any language
```

Options: `{ timeoutMs = 10000, clientName, capabilities }`.

If the stdio server exits before the handshake, the error includes the last lines of its stderr. `mcp.stderr` has everything it wrote so far. `await using mcp = await connectMcp(...)` closes it automatically.

The tester (`McpToolTester`) has these methods:

| Method | |
|---|---|
| `listTools()` | all tools, following `nextCursor` |
| `tool(name)` | one tool definition |
| `call(name, args?)` | `tools/call` result. `isError` results resolve; protocol errors reject. |
| `callText(name, args?)` | text content joined by newlines. Throws if the result is `isError`. |
| `toolsSnapshot({ fields?, keepSchemaDialect? })` | normalized `tools/list` for snapshots |
| `client` | the SDK `Client`, for resources, prompts and anything else |
| `close()` | closes the client (and the in-memory server) |

## Matchers

Matchers that take the tester are async, so `await` them. Matchers that take a result or a `Tool[]` run synchronously, and also accept a promise if you `await` them.

| Matcher | Received | Passes when |
|---|---|---|
| `toHaveTool(name, expected?)` | tester, `Tool[]`, `{ tools }` | tool exists. `expected` is matched as a subset (e.g. `{ annotations: { readOnlyHint: true } }`) |
| `toHaveTools(names)` | same | every name exists |
| `toAcceptToolInput(name, args)` | same | `args` validates against the tool's `inputSchema` (draft-07 or 2020-12). The tool is not called. |
| `toPassToolLint(options?)` | same | no lint errors (with `{ strict: true }`, no warnings either) |
| `toBeToolSuccess()` | result or promise | not `isError` and did not reject |
| `toBeToolError(text?)` | result or promise | `isError: true` or rejected (unknown tool, invalid params, timeout); optional `string` (contains) / `RegExp` |
| `toHaveTextContent(text)` | result or promise | joined text contains the string / matches the RegExp |
| `toHaveStructuredContent(partial)` | result or promise | `structuredContent` contains these fields. Asymmetric matchers like `expect.any(Number)` work. |

Failure messages show what came back: `expected a successful call, got isError result: "Note 99 not found"`.

## Lint rules

`lintTools(tools, options)` returns issues. `toPassToolLint(options)` fails on them.

| Rule | Default | Catches |
|---|---|---|
| `missing-description` | error | tool without a description |
| `short-description` | warn | description under `minDescriptionLength` (20) |
| `param-missing-description` | warn | top-level parameter without a description |
| `param-untyped` | warn | parameter with no `type` / `enum` / `anyOf` / … |
| `required-not-defined` | error | `required` lists a property that does not exist |
| `schema-not-object` | error | `inputSchema.type` is not `"object"` |
| `invalid-schema` | error | `inputSchema` does not compile |
| `name-format` | error | name breaks the MCP spec (1–128 chars of `A-Za-z0-9_-.`) |
| `name-portable` | warn | valid MCP, but outside `^[A-Za-z0-9_-]{1,64}$` that many model APIs require |
| `duplicate-name` | error | same name listed twice |

```ts
await expect(mcp).toPassToolLint({ strict: true, rules: { "param-untyped": "off" }, minDescriptionLength: 40 });
```

Run against `@modelcontextprotocol/server-everything`, it reports `get-resource-reference: parameter "resourceType" has no description`.

## Jest

Jest works through its ESM mode:

```js
// jest.config.mjs
export default { setupFilesAfterEnv: ["mcp-tool-test/jest"], transform: {} };
```

```sh
node --experimental-vm-modules node_modules/jest/bin/jest.js
```

The matchers and API are the same. For TypeScript tests use your usual ESM transform (`ts-jest` with `useESM`, or `@swc/jest`). With other runners, call `expect.extend(mcpMatchers)` yourself (`import { mcpMatchers } from "mcp-tool-test"`).

## How it compares

Checked 2026-12-15:

| | Runner | Transports | What it checks |
|---|---|---|---|
| **mcp-tool-test** | vitest **and** jest | in-memory, stdio (any language) | tool list, call results, error results, input schema, **agent-readiness lint** |
| [mcp-vitest](https://www.npmjs.com/package/mcp-vitest) | vitest only | in-process, stdio, URL | the most complete vitest option: fixtures, both SDK majors, sampling/elicitation doubles, output-schema matcher. Its README says it does not port to jest. |
| [@modelcontextprotocol/conformance](https://www.npmjs.com/package/@modelcontextprotocol/conformance) | its own CLI | — | whether the server follows the protocol, not whether *your* tools do the right thing |
| [mcp-jest](https://www.npmjs.com/package/mcp-jest) | own runner, JSON/string expectations | stdio | basic "tool exists / returns something" checks |
| [mcp-testing-kit](https://www.npmjs.com/package/mcp-testing-kit) | any | in-memory | connect + call helpers, no matchers |
| [@frontmcp/testing](https://www.npmjs.com/package/@frontmcp/testing) | jest | its own server runner | servers built with the FrontMCP framework |

Choose this package if you use jest, if you want one helper for in-process and spawned servers, or if you want tool descriptions and schemas checked the way an agent will read them. If you only use vitest and need sampling/elicitation doubles or SDK v2, use mcp-vitest.

## Requirements

Node 20+, ESM. `@modelcontextprotocol/sdk` 1.x is a peer dependency. vitest 3+ or jest 29+.

## License

MIT
