import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { offlineContext } from "@/lib/tools/testing";
import { clearRobinhoodAccounts, parseAccounts } from "./accounts";
import { individual, registration, sampleAccounts } from "./accounts.fixture";
import { robinhoodReadTools } from "./meta";
import { robinhoodModule, robinhoodPreset, robinhoodToolOptions } from "./module";

const listTools = vi.fn();
const callTool = vi.fn();
const saved = { robinhood: undefined as Record<string, unknown> | undefined };
vi.mock("@/lib/config/store", () => ({ readConfig: () => ({ modules: saved }) }));
const signedIn = { current: true };
vi.mock("@/lib/mcp/client", () => ({ connect: async () => ({ listTools, callTool }) }));
vi.mock("@/lib/mcp/oauth", async (original) => ({
  ...(await original<typeof import("@/lib/mcp/oauth")>()),
  isSignedIn: () => signedIn.current,
  readSignIn: () => signedIn.current ? { tokens: {}, client: { client_id: registration } } : undefined,
}));

const readOnly = { annotations: { readOnlyHint: true } };
const tool = (name: string, extra: Record<string, unknown> = {}) => ({ name, description: name, inputSchema: { type: "object" }, ...extra });

/** What Robinhood lists: reads, plus tools that act on the account. */
const served = [
  tool("get_equity_quotes", readOnly),
  tool("get_portfolio", readOnly),
  tool("get_equity_positions", { inputSchema: { type: "object", properties: { account_number: { type: "string" } } } }),
  tool("place_equity_order", { annotations: { readOnlyHint: false } }),
  // An act tool the server does not annotate: kept out by name, not by its hints.
  tool("cancel_equity_order"),
  tool("review_equity_order"),
  tool("get_bank_accounts", readOnly),
];

beforeEach(() => {
  clearRobinhoodAccounts();
  signedIn.current = true;
  saved.robinhood = undefined;
  callTool.mockReset();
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
    expect(await labels(cfg)).toEqual(["get_equity_quotes"]);
    expect(robinhoodPreset(cfg).allowTools).toEqual(["get_equity_quotes", "get_portfolio"]);
  });

  it("offers market data by default and no account tool until one is ticked", async () => {
    expect(await labels({})).toEqual(["get_equity_quotes"]);
    const defaults = robinhoodModule.defaultConfig.allowTools as string[];
    expect(defaults.filter((name) => robinhoodReadTools[name]?.account)).toEqual([]);
  });

  it("builds a scoped tool and adds the full account number only at the broker call", async () => {
    const catalog = parseAccounts(sampleAccounts, registration);
    const account = catalog.find(({ number }) => number === individual);
    if (!account) throw new Error("Missing fixture account");
    const config = { enabled: true, allowTools: ["get_equity_positions"], selectedAccounts: [account.value] };
    saved.robinhood = config;
    const response = (data: unknown) => ({ content: [{ type: "text", text: JSON.stringify({ data }) }] });
    callTool.mockResolvedValueOnce(response(sampleAccounts))
      .mockResolvedValueOnce(response({ positions: [{ symbol: "TEST", quantity: "4" }] }));
    const [positions] = await robinhoodModule.createTools(config, offlineContext());
    expect(positions.description).toContain("ending in 2345");
    expect(positions.description).not.toContain(individual);
    const result = await positions.execute("call", { account_number: "2345" });
    expect(result.content).toEqual([{ type: "text", text: JSON.stringify({
      data: { account_number: "2345", positions: [{ symbol: "TEST", quantity: "4" }] },
    }) }]);
    // Building the tools and the call share one account list.
    expect(callTool.mock.calls.map(([request]) => request.name)).toEqual(["get_accounts", "get_equity_positions"]);
    expect(callTool.mock.calls[1][0]).toEqual({ name: "get_equity_positions", arguments: { account_number: individual } });
  });

  it("keeps market tools when the account list cannot be read", async () => {
    const config = { enabled: true, allowTools: ["get_equity_quotes", "get_equity_positions"], selectedAccounts: ["any-choice"] };
    callTool.mockRejectedValueOnce(new Error("Robinhood is down"));
    const logged: string[] = [];
    const tools = await robinhoodModule.createTools(config, offlineContext({ log: (line) => logged.push(line) }));
    expect(tools.map((built) => built.label)).toEqual(["get_equity_quotes"]);
    expect(logged).toEqual([expect.stringContaining("account tools are left out")]);
  });

  it("lists the signed-in accounts as picker options, masked, and asks for a sign-in first", async () => {
    callTool.mockResolvedValueOnce({ content: [{ type: "text", text: JSON.stringify({ data: sampleAccounts }) }] });
    const listed = await robinhoodModule.ui?.options?.("selectedAccounts", {});
    expect(listed?.options.map(({ label }) => label)).toEqual([
      "Individual · ••••2345", "Individual · Crypto · ••••0123", "MCP · ••••6789", "MCP · Crypto · ••••0456",
    ]);
    expect(JSON.stringify(listed)).not.toContain(individual);
    signedIn.current = false;
    expect(await robinhoodModule.ui?.options?.("selectedAccounts", {})).toEqual({ options: [], message: expect.stringContaining("Sign in") });
  });

  it("stands in for a hand-added Robinhood server, by URL or through the old bridge", () => {
    const replaces = robinhoodModule.replacesMcpServer!;
    expect(replaces({ id: "a", name: "A", enabled: true, transport: "http", url: "https://agent.robinhood.com/mcp/trading/" })).toBe(true);
    expect(replaces({ id: "b", name: "B", enabled: true, transport: "stdio", command: "node", args: ["proxy.js", "https://agent.robinhood.com/mcp/trading", "--transport", "http-only"] })).toBe(true);
    expect(replaces({ id: "c", name: "C", enabled: true, transport: "http", url: "https://wiki.test/mcp" })).toBe(false);
  });

  it("offers nothing before sign-in, on a historical turn, or with an emptied selection", async () => {
    expect(await labels({}, "2025-06-30")).toEqual([]);
    expect(await labels({ allowTools: [] })).toEqual([]);
    signedIn.current = false;
    expect(await labels({})).toEqual([]);
    expect(listTools).not.toHaveBeenCalled();
  });

  it("files market results as tier 2 data", async () => {
    const [quotes] = await robinhoodModule.createTools({ allowTools: ["get_equity_quotes", "get_portfolio"] }, offlineContext());
    expect(quotes.meta).toMatchObject({ class: "data", effect: "read", supportsAsOf: false, source: { id: "robinhood", tier: 2, coverage: ["prices"] } });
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
    expect(result).toEqual({ ok: true, message: "Connected. 1 of the 2 tools you chose are listed by Robinhood. Robinhood does not list: get_financials." });
  });
});
