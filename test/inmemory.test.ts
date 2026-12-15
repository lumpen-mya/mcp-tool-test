import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/vitest.js";
import { connectMcp, type McpToolTester } from "../src/index.js";
// @ts-expect-error plain JS example
import { createServer } from "../examples/notes-server.mjs";

let mcp: McpToolTester;
beforeAll(async () => {
  mcp = await connectMcp(createServer);
});
afterAll(() => mcp.close());

describe("tool list", () => {
  it("has tools", async () => {
    await expect(mcp).toHaveTool("search_notes");
    await expect(mcp).not.toHaveTool("delete_note");
    await expect(mcp).toHaveTools(["search_notes", "get_note"]);
    await expect(mcp).toHaveTool("search_notes", {
      annotations: { readOnlyHint: true },
      inputSchema: { required: ["query"], properties: { query: { type: "string" } } },
    });
    await expect(expect(mcp).toHaveTool("nope")).rejects.toThrow(/it has: env_check, get_note, search_notes|it has: search_notes, get_note, env_check/);
  });

  it("matches the snapshot", async () => {
    expect(await mcp.toolsSnapshot({ fields: ["name", "inputSchema"] })).toMatchInlineSnapshot(`
      [
        {
          "inputSchema": {
            "properties": {},
            "type": "object",
          },
          "name": "env_check",
        },
        {
          "inputSchema": {
            "properties": {
              "id": {
                "description": "Note id from search_notes",
                "maximum": 9007199254740991,
                "minimum": -9007199254740991,
                "type": "integer",
              },
            },
            "required": [
              "id",
            ],
            "type": "object",
          },
          "name": "get_note",
        },
        {
          "inputSchema": {
            "properties": {
              "limit": {
                "description": "Maximum number of results (default 10)",
                "exclusiveMinimum": 0,
                "maximum": 50,
                "type": "integer",
              },
              "query": {
                "description": "Keyword to look for",
                "minLength": 1,
                "type": "string",
              },
            },
            "required": [
              "query",
            ],
            "type": "object",
          },
          "name": "search_notes",
        },
      ]
    `);
  });

  it("validates input against the schema without calling", async () => {
    await expect(mcp).toAcceptToolInput("search_notes", { query: "milk" });
    await expect(mcp).not.toAcceptToolInput("search_notes", {});
    await expect(mcp).not.toAcceptToolInput("search_notes", { query: "x", limit: 0 });
    await expect(expect(mcp).toAcceptToolInput("search_notes", { limit: 1 })).rejects.toThrow(/must have required property 'query'/);
  });

  it("lints tool definitions", async () => {
    await expect(mcp).toPassToolLint();
    await expect(mcp).toPassToolLint({ strict: true });
  });
});

describe("tool calls", () => {
  it("checks success, text and structured content", async () => {
    const result = await mcp.call("search_notes", { query: "milk" });
    expect(result).toBeToolSuccess();
    expect(result).toHaveTextContent("Groceries");
    expect(result).toHaveTextContent(/#1 /);
    expect(result).toHaveStructuredContent({ count: 1, notes: [{ title: "Groceries" }] });
    expect(result).toHaveStructuredContent({ count: expect.any(Number) });
    expect(result).not.toHaveStructuredContent({ count: 2 });
    expect(await mcp.callText("get_note", { id: 2 })).toContain("vitest");
  });

  it("accepts promises", async () => {
    await expect(mcp.call("search_notes", { query: "coffee" })).toBeToolSuccess();
    await expect(mcp.call("search_notes", { query: "zzz" })).toHaveTextContent("No notes found");
  });

  it("checks isError results and protocol errors", async () => {
    await expect(mcp.call("get_note", { id: 99 })).toBeToolError("Note 99 not found");
    await expect(mcp.call("get_note", { id: 99 })).toBeToolError(/not found/);
    await expect(mcp.call("get_note", { id: 1 })).not.toBeToolError();
    // invalid arguments and unknown tools come back as errors too
    await expect(mcp.call("get_note", { id: "x" })).toBeToolError();
    await expect(mcp.call("missing_tool")).toBeToolError(/missing_tool/);
    await expect(mcp.callText("get_note", { id: 99 })).rejects.toThrow(/isError: Note 99 not found/);
  });

  it("gives readable failure messages", async () => {
    await expect(expect(mcp.call("get_note", { id: 99 })).toBeToolSuccess()).rejects.toThrow(
      'expected a successful call, got isError result: "Note 99 not found"',
    );
    await expect(expect(mcp.call("get_note", { id: 1 })).toBeToolError()).rejects.toThrow(/expected a tool error, got success result/);
  });
});
