import type { CoverageDomain, SourceTier, ToolMeta } from "@/lib/tools/contracts";

/** Stable source id; the evidence ledger and the policy engine key on it. */
export const ROBINHOOD_SOURCE_ID = "robinhood";
export const ROBINHOOD_SOURCE_NAME = "Robinhood";
export const ROBINHOOD_MCP_URL = "https://agent.robinhood.com/mcp/trading";
/** A broker's market data and the person's own account, like any licensed vendor. */
export const ROBINHOOD_TIER: SourceTier = 2;

/**
 * The tools this connection may ever offer: reads only, by name, each with what it covers. The
 * server also lists tools that place, cancel or change orders, exercise options and edit
 * watchlists, scans and alerts, and tools that preview orders or read bank and card accounts. None
 * of those is here, so none reaches the agent, whatever the allowlist says. Names come from
 * Robinhood's published tool table (November 2026); a tool it adds later is not offered until it
 * is reviewed and listed here.
 */
export const robinhoodReadTools: Readonly<Record<string, { coverage: CoverageDomain[]; account?: true }>> = {
  // Market data.
  search: { coverage: ["prices"] },
  get_equity_quotes: { coverage: ["prices"] },
  get_equity_historicals: { coverage: ["prices"] },
  get_equity_fundamentals: { coverage: ["fundamentals"] },
  get_financials: { coverage: ["fundamentals"] },
  get_earnings_results: { coverage: ["earnings"] },
  get_earnings_calendar: { coverage: ["earnings"] },
  get_equity_analyst_ratings: { coverage: ["estimates"] },
  get_equity_technical_indicators: { coverage: ["prices"] },
  get_equity_price_book: { coverage: ["prices"] },
  get_equity_tradability: { coverage: ["prices"] },
  get_indexes: { coverage: ["prices"] },
  get_index_quotes: { coverage: ["prices"] },
  get_index_historicals: { coverage: ["prices"] },
  get_option_chains: { coverage: ["options"] },
  get_option_instruments: { coverage: ["options"] },
  get_option_quotes: { coverage: ["options"] },
  get_option_historicals: { coverage: ["options"] },
  get_currency_pairs: { coverage: ["prices"] },
  get_crypto_quotes: { coverage: ["prices"] },
  get_sec_filing_index: { coverage: ["filings"] },
  get_sec_filing: { coverage: ["filings"] },
  get_sec_filing_facts: { coverage: ["filings"] },
  get_sec_filing_facts_catalog: { coverage: ["filings"] },
  get_politician_trades: { coverage: ["ownership"] },
  get_popular_watchlists: { coverage: ["prices"] },
  get_scans: { coverage: ["prices"], account: true },
  get_scanner_filter_specs: { coverage: ["prices"] },
  get_scanner_datapoints: { coverage: ["prices"] },
  run_scan: { coverage: ["prices"], account: true },
  // The person's own account: positions, orders and results. Personal data, read only.
  get_accounts: { coverage: [], account: true },
  get_portfolio: { coverage: [], account: true },
  get_equity_positions: { coverage: [], account: true },
  get_equity_tax_lots: { coverage: [], account: true },
  get_equity_orders: { coverage: [], account: true },
  get_realized_pnl: { coverage: [], account: true },
  get_pnl_trade_history: { coverage: [], account: true },
  get_option_positions: { coverage: [], account: true },
  get_option_orders: { coverage: [], account: true },
  get_crypto_positions: { coverage: [], account: true },
  get_crypto_orders: { coverage: [], account: true },
  get_crypto_tax_lots: { coverage: [], account: true },
  get_watchlists: { coverage: [], account: true },
  get_watchlist_items: { coverage: [], account: true },
  get_option_watchlist: { coverage: [], account: true },
};

export function isRobinhoodReadTool(toolName: string): boolean {
  return Object.hasOwn(robinhoodReadTools, toolName);
}

export function robinhoodCoverage(toolName: string): CoverageDomain[] {
  return robinhoodReadTools[toolName]?.coverage ?? [];
}

/** Domains a Robinhood connection covers, given the tools the user allowed. */
export function robinhoodServerCoverage(toolNames: string[]): CoverageDomain[] {
  return [...new Set(toolNames.flatMap(robinhoodCoverage))];
}

/**
 * Metadata for one Robinhood tool, by its raw MCP tool name. Every value is live: nothing is
 * trimmed to a point in time, so a historical turn is offered none of these tools.
 */
export function robinhoodMeta(toolName: string): ToolMeta {
  return {
    class: "data",
    effect: "read",
    supportsAsOf: false,
    source: { id: ROBINHOOD_SOURCE_ID, name: ROBINHOOD_SOURCE_NAME, tier: ROBINHOOD_TIER, coverage: robinhoodCoverage(toolName) },
  };
}
