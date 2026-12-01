import type { McpServerConfig } from "@/lib/config/schema";
import { connect } from "@/lib/mcp/client";
import { isSignedIn, SignInRequiredError } from "@/lib/mcp/oauth";
import { mcpServerTools } from "@/lib/mcp/tools";
import { settingList } from "@/lib/tools/config";
import type { FinanceTool, Module } from "@/lib/tools/contracts";
import { errorMessage } from "@/lib/utils";
import {
  isRobinhoodReadTool,
  ROBINHOOD_SOURCE_ID,
  ROBINHOOD_SOURCE_NAME,
  ROBINHOOD_TIER,
  robinhoodMeta,
  robinhoodReadTools,
  robinhoodServerCoverage,
} from "./meta";

const MCP_URL = "https://agent.robinhood.com/mcp/trading";

/**
 * Market data only. Robinhood lets a signed-in agent read every account the person has, so no tool
 * that returns account data is on until the person ticks it.
 */
const defaultRobinhoodTools = [
  "search",
  "get_equity_quotes",
  "get_equity_historicals",
  "get_equity_fundamentals",
  "get_financials",
  "get_earnings_results",
  "get_earnings_calendar",
  "get_equity_analyst_ratings",
  "get_index_quotes",
];

/** Every read tool, offered as allowlist choices in settings; account tools are marked. */
export const robinhoodToolOptions = Object.keys(robinhoodReadTools);

type Cfg = Record<string, unknown>;

/** The tools the user allowed, kept to the read tools this connection may offer. */
function allowedTools(cfg: Cfg): string[] {
  return settingList(cfg, "allowTools", defaultRobinhoodTools).filter(isRobinhoodReadTool);
}

/**
 * Robinhood's official MCP server, signed in to with OAuth. Calls are not cached: quotes are live
 * and account reads are personal, so neither is kept in the shared cache folder.
 */
export function robinhoodPreset(cfg: Cfg): McpServerConfig {
  const allowTools = allowedTools(cfg);
  return {
    id: ROBINHOOD_SOURCE_ID,
    name: ROBINHOOD_SOURCE_NAME,
    enabled: true,
    class: "data",
    tier: ROBINHOOD_TIER,
    coverage: robinhoodServerCoverage(allowTools),
    transport: "http",
    url: MCP_URL,
    allowTools,
    cacheTtlSeconds: 0,
  };
}

export const robinhoodModule: Module = {
  id: "robinhood",
  name: "Robinhood",
  kind: "data-provider",
  description:
    "Your own Robinhood account through Robinhood's official MCP server: quotes, price history, fundamentals and earnings, and your portfolio and positions. Read only: tools that place or change orders are never offered.",

  settings: [
    {
      key: "allowTools",
      label: "Tools",
      type: "multiselect",
      options: robinhoodToolOptions.map((value) => ({
        value,
        label: robinhoodReadTools[value]?.account ? `${value} (your account)` : value,
      })),
      help: "Read tools exposed to the agent. Tools marked your account are off until you tick them: Robinhood gives a signed-in agent every account you hold, and these return their positions, orders and results, kept in the chat's evidence on this machine.",
    },
  ],

  defaultConfig: {
    enabled: false,
    allowTools: [...defaultRobinhoodTools],
  },

  signInServer: robinhoodPreset,

  async validate(cfg) {
    const server = robinhoodPreset(cfg);
    if (!isSignedIn(server)) return { ok: false, message: "Not signed in. Choose Sign in to connect your Robinhood account." };
    try {
      const client = await connect(server);
      const listed = new Set((await client.listTools()).tools.map((tool) => tool.name));
      const allowed = server.allowTools ?? [];
      const offered = allowed.filter((name) => listed.has(name));
      const missing = allowed.filter((name) => !listed.has(name));
      const summary = `Connected. ${offered.length} of the ${allowed.length} tools you chose are offered.`;
      return { ok: true, message: missing.length ? `${summary} Robinhood does not list: ${missing.join(", ")}.` : summary };
    } catch (error) {
      if (error instanceof SignInRequiredError) return { ok: false, message: "Robinhood asked you to sign in again. Choose Sign in." };
      return { ok: false, message: `Could not reach Robinhood: ${errorMessage(error)}` };
    }
  },

  async createTools(cfg, ctx): Promise<FinanceTool[]> {
    // Nothing here is point in time, so a historical turn gets none of it.
    if (ctx.asOf) return [];
    const server = robinhoodPreset(cfg);
    const allowed = new Set(server.allowTools);
    // An emptied selection offers nothing; to the shared connector it would mean every tool.
    if (allowed.size === 0 || !isSignedIn(server)) return [];
    return mcpServerTools(server, {
      // Only read tools reach `allowTools`, so this is the gate: nothing else is ever offered.
      include: (name) => allowed.has(name),
      meta: robinhoodMeta,
    });
  },
};
