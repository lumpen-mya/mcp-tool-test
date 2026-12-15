import { describe, expect, it } from "vitest";
import "../src/vitest.js";
import { connectMcp } from "../src/index.js";

const server = { command: process.execPath, args: ["examples/notes-server.mjs"] };

describe("stdio", () => {
  it("spawns the server and calls tools", async () => {
    await using mcp = await connectMcp(server);
    expect(mcp.transport).toBe("stdio");
    await expect(mcp).toHaveTools(["search_notes", "get_note"]);
    await expect(mcp.call("search_notes", { query: "ideas" })).toHaveStructuredContent({ count: 1 });
  });

  it("passes env to the server", async () => {
    await using mcp = await connectMcp({ ...server, env: { NOTES_TOKEN: "abc" } });
    await expect(mcp.call("env_check")).toHaveTextContent("token set");
  });

  it("reports server stderr when the server dies", async () => {
    await expect(connectMcp({ ...server, env: { NOTES_CRASH: "1" } }, { timeoutMs: 3000 })).rejects.toThrow(/boom: NOTES_CRASH is set/);
  });
});
