import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export type ToolField = "name" | "title" | "description" | "inputSchema" | "outputSchema" | "annotations" | "icons" | "execution";

export interface SnapshotOptions {
  /** Keep only these fields of each tool. Default: every field except `_meta`. */
  fields?: ToolField[];
  /** Keep `$schema` keys (they change with SDK/zod versions). Default false. */
  keepSchemaDialect?: boolean;
}

function sortDeep(value: unknown, dropDialect: boolean): unknown {
  if (Array.isArray(value)) return value.map((v) => sortDeep(v, dropDialect));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v === undefined) continue;
      if (dropDialect && key === "$schema") continue;
      out[key] = sortDeep(v, dropDialect);
    }
    return out;
  }
  return value;
}

/** Stable, diff-friendly form of a `tools/list` result for snapshots. */
export function toolsSnapshot(tools: Tool[], options: SnapshotOptions = {}): Record<string, unknown>[] {
  return [...tools]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((tool) => {
      const picked: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(tool)) {
        if (k === "_meta") continue;
        if (options.fields && !options.fields.includes(k as ToolField)) continue;
        picked[k] = v;
      }
      return sortDeep(picked, !options.keepSchemaDialect) as Record<string, unknown>;
    });
}
