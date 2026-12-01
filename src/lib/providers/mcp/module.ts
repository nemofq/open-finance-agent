import type { McpServerConfig } from "@/lib/config/schema";
import type { FinanceTool, Module, ModuleContext } from "@/lib/tools/contracts";
import { errorMessage } from "@/lib/utils";
import { mcpServerTools } from "@/lib/mcp/tools";
import { endpointOf } from "@/lib/mcp/oauth";
import { ROBINHOOD_MCP_URL, ROBINHOOD_SOURCE_ID } from "@/lib/providers/robinhood/meta";

function isRobinhood(server: McpServerConfig): boolean {
  return [server.url, ...(server.args ?? [])].some((value) => value && endpointOf(value).replace(/\/$/, "") === ROBINHOOD_MCP_URL);
}

/**
 * User-added MCP servers. Unlike every other module its tools come from `config.mcp.servers`
 * rather than `config.modules.mcp`, which `extraConfig` hands to `createTools` as `servers`.
 */
export const mcpModule: Module = {
  id: "mcp",
  name: "MCP servers",
  kind: "tool",
  description:
    "Connect any Model Context Protocol server (remote HTTP or local stdio) and expose its tools to the agent.",
  settings: [],
  defaultConfig: { enabled: true },
  extraConfig: (config) => ({
    // A directly configured Robinhood server would bypass the native card’s account selection.
    servers: config.modules[ROBINHOOD_SOURCE_ID]?.enabled === true
      ? config.mcp.servers.filter((server) => !isRobinhood(server))
      : config.mcp.servers,
  }),

  async createTools(cfg, ctx: ModuleContext): Promise<FinanceTool[]> {
    const servers = (Array.isArray(cfg.servers) ? cfg.servers : []) as McpServerConfig[];
    const lists = await Promise.all(
      servers
        .filter((server) => server.enabled)
        .map(async (server) => {
          try {
            return await mcpServerTools(server);
          } catch (error) {
            // One unreachable server must not take the whole agent down.
            ctx.log(`MCP server "${server.id}" unavailable: ${errorMessage(error)}`);
            return [];
          }
        }),
    );
    return lists.flat();
  },
};
