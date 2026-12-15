import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type {
  CallToolResult,
  ClientCapabilities,
  Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { toolsSnapshot, type SnapshotOptions } from "./normalize.js";

/** Anything with `connect(transport)`: an `McpServer` or a low-level `Server` from the SDK. */
export interface ServerLike {
  connect(transport: Transport): Promise<void>;
  close?(): Promise<void>;
}

/** Spawn the server as a child process and talk to it over stdio (any language). */
export interface StdioTarget {
  command: string;
  args?: string[];
  /** Merged over `process.env`. */
  env?: Record<string, string | undefined>;
  cwd?: string;
}

export type ConnectTarget =
  | ServerLike
  | (() => ServerLike | Promise<ServerLike>)
  | StdioTarget;

export interface ConnectOptions {
  /** Client name sent in `initialize`. Default `mcp-tool-test`. */
  clientName?: string;
  /** Client capabilities sent in `initialize`. */
  capabilities?: ClientCapabilities;
  /** Per-request timeout in ms. Default 10000. */
  timeoutMs?: number;
}

export interface CallOptions {
  timeoutMs?: number;
}

function isStdioTarget(t: unknown): t is StdioTarget {
  return typeof t === "object" && t !== null && typeof (t as StdioTarget).command === "string";
}

function isServerLike(t: unknown): t is ServerLike {
  return typeof t === "object" && t !== null && typeof (t as ServerLike).connect === "function";
}

/**
 * A connected MCP client plus test helpers. Create it with `connectMcp()`.
 * Close it in `afterEach`/`afterAll`, or use `await using`.
 */
export class McpToolTester {
  #stderr: string[] = [];
  #server?: ServerLike;
  #timeoutMs: number;

  /** @internal */
  constructor(
    /** The official SDK client, for anything the helpers do not cover. */
    readonly client: Client,
    readonly transport: "memory" | "stdio",
    timeoutMs: number,
    server?: ServerLike,
  ) {
    this.#timeoutMs = timeoutMs;
    this.#server = server;
  }

  /** @internal */
  _pushStderr(chunk: string) {
    this.#stderr.push(chunk);
  }

  /** What the stdio server wrote to stderr so far (empty for in-memory). */
  get stderr(): string {
    return this.#stderr.join("");
  }

  /** All tools from `tools/list`, following pagination. */
  async listTools(): Promise<Tool[]> {
    const tools: Tool[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.client.listTools(cursor ? { cursor } : undefined, {
        timeout: this.#timeoutMs,
      });
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    return tools;
  }

  /** One tool definition by name, or `undefined`. */
  async tool(name: string): Promise<Tool | undefined> {
    return (await this.listTools()).find((t) => t.name === name);
  }

  /**
   * `tools/call`. Resolves with the result, including `isError: true` results.
   * Rejects on protocol errors (unknown tool, invalid params, timeout), which
   * `toBeToolError()` also accepts.
   */
  async call(name: string, args: Record<string, unknown> = {}, options: CallOptions = {}): Promise<CallToolResult> {
    return (await this.client.callTool({ name, arguments: args }, undefined, {
      timeout: options.timeoutMs ?? this.#timeoutMs,
    })) as CallToolResult;
  }

  /** `tools/call` and return the text content joined by newlines. Throws if the result is an error. */
  async callText(name: string, args: Record<string, unknown> = {}, options: CallOptions = {}): Promise<string> {
    const result = await this.call(name, args, options);
    const text = resultText(result);
    if (result.isError) throw new Error(`Tool "${name}" returned isError: ${text}`);
    return text;
  }

  /**
   * `tools/list` normalized for `toMatchSnapshot()` / `toMatchInlineSnapshot()`:
   * sorted by name, object keys sorted, `$schema` and `_meta` dropped.
   */
  async toolsSnapshot(options?: SnapshotOptions) {
    return toolsSnapshot(await this.listTools(), options);
  }

  async close(): Promise<void> {
    await this.client.close();
    await this.#server?.close?.();
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }
}

/** Join the text items of a tool result. */
export function resultText(result: CallToolResult): string {
  return (result.content ?? [])
    .filter((c): c is { type: "text"; text: string } => c.type === "text")
    .map((c) => c.text)
    .join("\n");
}

/**
 * Connect the official SDK client to your server.
 *
 * - `connectMcp(server)` / `connectMcp(() => createServer())`: in-memory, same process.
 * - `connectMcp({ command: "node", args: ["dist/server.js"] })`: spawn over stdio.
 */
export async function connectMcp(target: ConnectTarget, options: ConnectOptions = {}): Promise<McpToolTester> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const client = new Client(
    { name: options.clientName ?? "mcp-tool-test", version: "0.0.0" },
    { capabilities: options.capabilities ?? {} },
  );

  if (isStdioTarget(target)) {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries({ ...process.env, ...target.env })) {
      if (v !== undefined) env[k] = v;
    }
    const transport = new StdioClientTransport({
      command: target.command,
      args: target.args,
      env,
      cwd: target.cwd,
      stderr: "pipe",
    });
    const tester = new McpToolTester(client, "stdio", timeoutMs);
    transport.stderr?.on("data", (d: Buffer) => tester._pushStderr(d.toString()));
    try {
      await client.connect(transport, { timeout: timeoutMs });
    } catch (err) {
      await transport.close().catch(() => {});
      const tail = tester.stderr.trim().split("\n").slice(-20).join("\n");
      throw new Error(
        `Could not connect to "${[target.command, ...(target.args ?? [])].join(" ")}" over stdio: ${(err as Error).message}` +
          (tail ? `\n--- server stderr ---\n${tail}` : ""),
        { cause: err },
      );
    }
    return tester;
  }

  const server = typeof target === "function" ? await target() : target;
  if (!isServerLike(server)) {
    throw new TypeError(
      "connectMcp() expects an McpServer/Server instance, a factory returning one, or { command, args } for stdio.",
    );
  }
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport, { timeout: timeoutMs });
  return new McpToolTester(client, "memory", timeoutMs, server);
}
