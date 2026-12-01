import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { offlineContext } from "@/lib/tools/testing";
import { robinhoodReadTools } from "./meta";
import { robinhoodModule, robinhoodPreset, robinhoodToolOptions } from "./module";

const listTools = vi.fn();
const signedIn = { current: true };
vi.mock("@/lib/mcp/client", () => ({ connect: async () => ({ listTools, callTool: vi.fn() }) }));
vi.mock("@/lib/mcp/oauth", async (original) => ({
  ...(await original<typeof import("@/lib/mcp/oauth")>()),
  isSignedIn: () => signedIn.current,
}));

const readOnly = { annotations: { readOnlyHint: true } };
const tool = (name: string, extra: Record<string, unknown> = {}) => ({ name, description: name, inputSchema: { type: "object" }, ...extra });

/** What Robinhood lists: reads, plus tools that act on the account. */
const served = [
  tool("get_equity_quotes", readOnly),
  tool("get_portfolio", readOnly),
  tool("get_equity_positions"),
  tool("place_equity_order", { annotations: { readOnlyHint: false } }),
  // An act tool the server does not annotate: kept out by name, not by its hints.
  tool("cancel_equity_order"),
  tool("review_equity_order"),
  tool("get_bank_accounts", readOnly),
];

beforeEach(() => {
  signedIn.current = true;
  listTools.mockResolvedValue({ tools: served });
});

afterEach(() => {
  vi.clearAllMocks();
});

const labels = async (cfg: Record<string, unknown>, asOf?: string) =>
  (await robinhoodModule.createTools(cfg, offlineContext({ asOf }))).map((built) => built.label);

describe("Robinhood connection", () => {
  it("is off by default and signs in to Robinhood's own server", () => {
    expect(robinhoodModule.defaultConfig.enabled).toBe(false);
    expect(robinhoodModule.signInServer?.({})).toMatchObject({
      id: "robinhood",
      transport: "http",
      url: "https://agent.robinhood.com/mcp/trading",
      class: "data",
      tier: 2,
      cacheTtlSeconds: 0,
    });
  });

  it("offers only read tools in settings", () => {
    // Robinhood's act, preview and banking tools, as its tool table lists them.
    const neverOffered = [
      "place_equity_order", "cancel_equity_order", "place_option_order", "cancel_option_order", "exercise_option",
      "cancel_option_exercise", "place_crypto_order", "cancel_crypto_order", "place_advanced_order", "cancel_advanced_order",
      "decline_trade_approval", "create_watchlist", "update_watchlist", "add_to_watchlist", "remove_from_watchlist",
      "create_scan", "update_scan_filters", "create_alert", "update_alert", "delete_alert", "mark_alerts_read",
      "review_equity_order", "review_option_order", "preview_crypto_order", "get_bank_accounts", "get_banking_transactions",
      "get_credit_card_account", "get_credit_transactions",
    ];
    expect(robinhoodToolOptions.filter((name) => neverOffered.includes(name))).toEqual([]);
    expect(robinhoodToolOptions).toEqual(expect.arrayContaining(["get_equity_quotes", "get_portfolio"]));
  });

  it("never offers a tool that acts on the account, even if config allowlists it", async () => {
    const cfg = { allowTools: ["get_equity_quotes", "get_portfolio", "place_equity_order", "cancel_equity_order", "review_equity_order", "get_bank_accounts"] };
    expect(await labels(cfg)).toEqual(["get_equity_quotes", "get_portfolio"]);
    expect(robinhoodPreset(cfg).allowTools).toEqual(["get_equity_quotes", "get_portfolio"]);
  });

  it("offers market data by default and no account tool until one is ticked", async () => {
    expect(await labels({})).toEqual(["get_equity_quotes"]);
    const defaults = robinhoodModule.defaultConfig.allowTools as string[];
    expect(defaults.filter((name) => robinhoodReadTools[name]?.account)).toEqual([]);
  });

  it("offers nothing before sign-in, on a historical turn, or with an emptied selection", async () => {
    expect(await labels({}, "2025-06-30")).toEqual([]);
    expect(await labels({ allowTools: [] })).toEqual([]);
    signedIn.current = false;
    expect(await labels({})).toEqual([]);
    expect(listTools).not.toHaveBeenCalled();
  });

  it("files results as tier 2 data, account reads included", async () => {
    const [quotes, portfolio] = await robinhoodModule.createTools({ allowTools: ["get_equity_quotes", "get_portfolio"] }, offlineContext());
    expect(quotes.meta).toMatchObject({ class: "data", effect: "read", supportsAsOf: false, source: { id: "robinhood", tier: 2, coverage: ["prices"] } });
    expect(portfolio.meta.source?.coverage).toEqual([]);
    expect(robinhoodReadTools.get_portfolio?.account).toBe(true);
  });
});

describe("Robinhood validate", () => {
  it("asks for a sign-in first", async () => {
    signedIn.current = false;
    expect(await robinhoodModule.validate?.({})).toEqual({ ok: false, message: expect.stringContaining("Choose Sign in") });
  });

  it("says how many chosen tools Robinhood lists", async () => {
    const result = await robinhoodModule.validate?.({ allowTools: ["get_equity_quotes", "get_financials"] });
    expect(result).toEqual({ ok: true, message: "Connected. 1 of the 2 tools you chose are offered. Robinhood does not list: get_financials." });
  });
});
