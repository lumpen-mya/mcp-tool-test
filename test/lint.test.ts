import { describe, expect, it } from "vitest";
import "../src/vitest.js";
import { lintTools, toolsSnapshot } from "../src/index.js";

const bad = [
  { name: "do", inputSchema: { type: "object", properties: { x: {} }, required: ["x", "y"] } },
  { name: "has space", description: "A perfectly fine description here.", inputSchema: { type: "object" } },
  { name: "mcp.server.tool", description: "A perfectly fine description here.", inputSchema: { type: "object" } },
  { name: "do", description: "short", inputSchema: { type: "string" } },
  { name: "broken", description: "A perfectly fine description here.", inputSchema: { type: "object", properties: { a: { type: "nope" } } } },
] as never[];

describe("lintTools", () => {
  it("finds issues", () => {
    const rules = lintTools(bad).map((i) => `${i.tool}:${i.rule}:${i.severity}`);
    expect(rules).toEqual([
      "do:missing-description:error",
      "do:required-not-defined:error",
      "do:param-missing-description:warn",
      "do:param-untyped:warn",
      "has space:name-format:error",
      "mcp.server.tool:name-portable:warn",
      "do:duplicate-name:error",
      "do:short-description:warn",
      "do:schema-not-object:error",
      "broken:invalid-schema:error",
      "broken:param-missing-description:warn",
    ]);
  });

  it("respects rule overrides", () => {
    const issues = lintTools(bad, { rules: { "param-untyped": "off", "name-portable": "error" } });
    expect(issues.some((i) => i.rule === "param-untyped")).toBe(false);
    expect(issues.find((i) => i.rule === "name-portable")?.severity).toBe("error");
  });

  it("matcher lists issues", () => {
    expect(() => expect(bad).toPassToolLint()).toThrow(/do: no description/);
    expect(bad).not.toPassToolLint();
    expect({ tools: [] }).toPassToolLint();
  });
});

describe("toolsSnapshot", () => {
  it("sorts and drops volatile keys", () => {
    const snap = toolsSnapshot([
      { name: "b", inputSchema: { type: "object", $schema: "http://json-schema.org/draft-07/schema#" }, _meta: { x: 1 } },
      { name: "a", description: undefined, inputSchema: { type: "object" } },
    ] as never[]);
    expect(snap).toEqual([{ name: "a", inputSchema: { type: "object" } }, { name: "b", inputSchema: { type: "object" } }]);
    expect(Object.keys(snap[0]!)).toEqual(["inputSchema", "name"]);
  });
});
