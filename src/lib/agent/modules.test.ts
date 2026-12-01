import { Type } from "typebox";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "@/lib/config/schema";
import type { FinanceTool, Module } from "@/lib/tools/contracts";
import { offlineContext } from "@/lib/tools/testing";
import { collectTools } from "./modules";

function tool(name: string, from: string): FinanceTool {
  return {
    name,
    label: from,
    description: name,
    parameters: Type.Object({}),
    meta: { class: "general", effect: "external" },
    execute: async () => ({ content: [{ type: "text", text: from }], details: {} }),
  };
}

function module(id: string, tools: FinanceTool[]): Module {
  return { id, name: id, kind: "tool", description: id, settings: [], defaultConfig: { enabled: true }, createTools: async () => tools };
}

describe("collectTools", () => {
  it("offers a tool name once, from the first module that has it", async () => {
    const logged: string[] = [];
    const tools = await collectTools(
      defaultConfig(),
      [module("robinhood", [tool("robinhood__get_equity_quotes", "built-in")]), module("mcp", [tool("robinhood__get_equity_quotes", "hand-added"), tool("other__x", "hand-added")])],
      offlineContext({ log: (line) => logged.push(line) }),
    );
    expect(tools.map((built) => [built.name, built.label])).toEqual([
      ["robinhood__get_equity_quotes", "built-in"],
      ["other__x", "hand-added"],
    ]);
    expect(logged).toEqual([expect.stringContaining("robinhood__get_equity_quotes")]);
  });
});
