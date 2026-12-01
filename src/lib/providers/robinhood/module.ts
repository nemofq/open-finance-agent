import type { McpServerConfig } from "@/lib/config/schema";
import { readConfig } from "@/lib/config/store";
import { connect } from "@/lib/mcp/client";
import { endpointOf, isSignedIn, SignInRequiredError } from "@/lib/mcp/oauth";
import { mcpServerTools } from "@/lib/mcp/tools";
import { settingList } from "@/lib/tools/config";
import type { FinanceTool, Module } from "@/lib/tools/contracts";
import { errorMessage, isRecord } from "@/lib/utils";
import { accountChoices, loadRobinhoodAccounts, ROBINHOOD_ACCOUNTS_SETTING, type RobinhoodAccount } from "./accounts";
import { accountToolAvailable, accountToolDescription, runAccountTool } from "./account-tools";
import {
  isRobinhoodReadTool,
  ROBINHOOD_SOURCE_ID,
  ROBINHOOD_MCP_URL,
  ROBINHOOD_SOURCE_NAME,
  ROBINHOOD_TIER,
  robinhoodMeta,
  robinhoodReadTools,
  robinhoodServerCoverage,
} from "./meta";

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
    url: ROBINHOOD_MCP_URL,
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
      key: ROBINHOOD_ACCOUNTS_SETTING,
      label: "Accounts the agent can read",
      type: "multiselect",
      optionsFromModule: true,
      help: "Robinhood's sign-in covers every account you hold; the agent reads only the ones ticked here. Signing out, or signing in again from another address, clears these choices.",
    },
    {
      key: "allowTools",
      label: "Tools",
      type: "multiselect",
      options: robinhoodToolOptions.map((value) => ({
        value,
        label: robinhoodReadTools[value]?.account ? `${value} (your account)` : value,
      })),
      help: "Tools marked your account need an account ticked above too, and some need every account ticked. Their results become evidence in the chat.",
    },
  ],

  defaultConfig: {
    enabled: false,
    allowTools: [...defaultRobinhoodTools],
    [ROBINHOOD_ACCOUNTS_SETTING]: [],
  },

  signInServer: robinhoodPreset,

  // The old mcp-remote bridge, or Robinhood added by URL, would otherwise reach every account.
  replacesMcpServer: (server) =>
    [server.url, ...(server.args ?? [])].some((value) => value !== undefined && endpointOf(value).replace(/\/$/, "") === ROBINHOOD_MCP_URL),

  ui: {
    async options(key, cfg, signal) {
      if (key !== ROBINHOOD_ACCOUNTS_SETTING) return { options: [] };
      const server = robinhoodPreset(cfg);
      if (!isSignedIn(server)) return { options: [], message: "Sign in to list your Robinhood accounts." };
      const accounts = accountChoices(await loadRobinhoodAccounts(server, signal, { fresh: true }));
      if (accounts.length === 0) return { options: [], message: "Robinhood did not list any accounts." };
      return { options: accounts.map(({ value, lastFour, type }) => ({ value, label: `${type} · ••••${lastFour}` })) };
    },
  },

  async validate(cfg) {
    const server = robinhoodPreset(cfg);
    if (!isSignedIn(server)) return { ok: false, message: "Not signed in. Choose Sign in to connect your Robinhood account." };
    try {
      const client = await connect(server);
      const listed = new Set((await client.listTools()).tools.map((tool) => tool.name));
      const allowed = server.allowTools ?? [];
      const offered = allowed.filter((name) => listed.has(name));
      const missing = allowed.filter((name) => !listed.has(name));
      const summary = `Connected. ${offered.length} of the ${allowed.length} tools you chose are listed by Robinhood.`;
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
    const choices = new Set(settingList(cfg, ROBINHOOD_ACCOUNTS_SETTING));
    const hasAccountTools = choices.size > 0 && [...allowed].some((name) => robinhoodReadTools[name]?.account);
    let accounts: RobinhoodAccount[] = [];
    if (hasAccountTools) {
      try {
        accounts = await loadRobinhoodAccounts(server);
      } catch (error) {
        // Without the account list no account tool is offered; market data still is.
        ctx.log(`Robinhood accounts unavailable, so account tools are left out: ${errorMessage(error)}`);
      }
    }
    const currentChoices = () => {
      const current = readConfig().modules[ROBINHOOD_SOURCE_ID];
      if (current?.enabled !== true || !isSignedIn(server)) return new Set<string>();
      return new Set(settingList(current, ROBINHOOD_ACCOUNTS_SETTING).filter((choice) => choices.has(choice)));
    };

    return mcpServerTools(server, {
      include: (name, schema) => allowed.has(name) && (!robinhoodReadTools[name]?.account ||
        accountToolAvailable(name, new Set(Object.keys(schema.properties ?? {})), accounts, choices)),
      meta: robinhoodMeta,
      execute: (name, accepts) => {
        if (!robinhoodReadTools[name]?.account) return undefined;
        return async (_id, raw, signal) => {
          const current = readConfig().modules[ROBINHOOD_SOURCE_ID];
          if (!current || !allowedTools(current).includes(name)) throw new Error("This Robinhood tool was disabled in Settings.");
          const args = isRecord(raw) ? raw : {};
          const text = await runAccountTool(server, name, accepts, args, currentChoices, signal);
          const latest = readConfig().modules[ROBINHOOD_SOURCE_ID];
          if (!latest || !allowedTools(latest).includes(name)) throw new Error("This Robinhood tool was disabled in Settings.");
          return { content: [{ type: "text", text }], details: {} };
        };
      },
      describe: (name, description) => accountToolDescription(name, description, accounts, choices),
    });
  },
};
