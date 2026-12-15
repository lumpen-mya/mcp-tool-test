// A small MCP server used by the tests and the README.
// In-memory: import { createServer } and pass it to connectMcp().
// stdio:     node examples/notes-server.mjs
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pathToFileURL } from "node:url";
import { z } from "zod";

export function createServer() {
  const notes = [
    { id: 1, title: "Groceries", body: "milk, eggs, coffee" },
    { id: 2, title: "Ideas", body: "test MCP servers in vitest" },
  ];
  const server = new McpServer({ name: "notes", version: "1.0.0" });

  server.registerTool(
    "search_notes",
    {
      title: "Search notes",
      description: "Search the user's notes by keyword in the title or body. Use when the user asks to find a note.",
      inputSchema: {
        query: z.string().min(1).describe("Keyword to look for"),
        limit: z.number().int().positive().max(50).optional().describe("Maximum number of results (default 10)"),
      },
      outputSchema: {
        count: z.number(),
        notes: z.array(z.object({ id: z.number(), title: z.string() })),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ query, limit = 10 }) => {
      const q = query.toLowerCase();
      const hits = notes
        .filter((n) => n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q))
        .slice(0, limit)
        .map(({ id, title }) => ({ id, title }));
      const structuredContent = { count: hits.length, notes: hits };
      return {
        content: [{ type: "text", text: hits.length ? hits.map((h) => `#${h.id} ${h.title}`).join("\n") : "No notes found" }],
        structuredContent,
      };
    },
  );

  server.registerTool(
    "get_note",
    {
      description: "Read one note by id. Use after search_notes to show the full text.",
      inputSchema: { id: z.number().int().describe("Note id from search_notes") },
    },
    async ({ id }) => {
      const note = notes.find((n) => n.id === id);
      if (!note) return { isError: true, content: [{ type: "text", text: `Note ${id} not found` }] };
      return { content: [{ type: "text", text: `${note.title}\n\n${note.body}` }] };
    },
  );

  server.registerTool(
    "env_check",
    {
      description: "Report whether NOTES_TOKEN is set in the server environment. Used to test stdio env passing.",
      inputSchema: {},
    },
    async () => ({ content: [{ type: "text", text: process.env.NOTES_TOKEN ? "token set" : "token missing" }] }),
  );

  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.env.NOTES_CRASH) {
    console.error("boom: NOTES_CRASH is set");
    process.exit(1);
  }
  await createServer().connect(new StdioServerTransport());
}
