import { connectMcp } from "mcp-tool-test";
import { createServer } from "../notes-server.mjs";

let mcp;
beforeAll(async () => {
  mcp = await connectMcp(createServer);
});
afterAll(() => mcp.close());

test("tools/list", async () => {
  await expect(mcp).toHaveTools(["search_notes", "get_note"]);
  await expect(mcp).toPassToolLint({ strict: true });
  await expect(mcp).not.toAcceptToolInput("search_notes", {});
  expect(await mcp.toolsSnapshot({ fields: ["name"] })).toMatchInlineSnapshot(`
[
  {
    "name": "env_check",
  },
  {
    "name": "get_note",
  },
  {
    "name": "search_notes",
  },
]
`);
});

test("tool calls", async () => {
  await expect(mcp.call("search_notes", { query: "milk" })).toHaveStructuredContent({ count: 1 });
  await expect(mcp.call("get_note", { id: 99 })).toBeToolError(/not found/);
});

test("stdio", async () => {
  const proc = await connectMcp({ command: process.execPath, args: ["examples/notes-server.mjs"] });
  try {
    await expect(proc.call("get_note", { id: 1 })).toHaveTextContent("Groceries");
  } finally {
    await proc.close();
  }
});
