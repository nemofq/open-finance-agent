import { beforeEach, describe, expect, it, vi } from "vitest";
import { accountToolAvailable, runAccountTool } from "./account-tools";
import { accountChoices, clearRobinhoodAccounts, parseAccounts } from "./accounts";
import { individual, individualCrypto, mcp, mcpCrypto, registration, sampleAccounts } from "./accounts.fixture";
import { robinhoodPreset } from "./module";

const callTool = vi.fn();
vi.mock("@/lib/mcp/client", () => ({ connect: async () => ({ callTool }) }));
vi.mock("@/lib/mcp/oauth", async (original) => ({
  ...(await original<typeof import("@/lib/mcp/oauth")>()),
  readSignIn: () => ({ tokens: {}, client: { client_id: "sample-registration-id" } }),
}));

const server = robinhoodPreset({});
const catalog = parseAccounts(sampleAccounts, registration);
const choices = (...numbers: string[]) => new Set(catalog.filter(({ number }) => numbers.includes(number)).map(({ value }) => value));
const selected = choices(individual);
const all = choices(individual, individualCrypto, mcp, mcpCrypto);
const equityArgs = new Set(["account_number", "nonzero", "cursor"]);
const result = (data: unknown) => ({ content: [{ type: "text", text: JSON.stringify({ data, guide: "Provider guide" }) }] });

beforeEach(() => {
  // Each case scripts Robinhood's replies from the account list on, so none is reused.
  clearRobinhoodAccounts();
  callTool.mockReset();
  callTool.mockResolvedValueOnce(result(sampleAccounts));
});

describe("Robinhood account policy", () => {
  it("lists brokerage and crypto separately with opaque choices and masked numbers", () => {
    const options = accountChoices(catalog);
    expect(options.map(({ lastFour, type }) => [type, lastFour])).toEqual([
      ["Individual", "2345"], ["Individual · Crypto", "0123"], ["MCP", "6789"], ["MCP · Crypto", "0456"],
    ]);
    expect(JSON.stringify(options)).not.toContain(individual);
    expect(JSON.stringify(options)).not.toContain(individualCrypto);
    expect(accountChoices(parseAccounts(sampleAccounts, "replacement-registration"))).not.toEqual(options);
  });

  it("requires a selection and an identifiable argument before offering account tools", () => {
    expect(accountToolAvailable("get_equity_positions", equityArgs, catalog, new Set())).toBe(false);
    expect(accountToolAvailable("get_equity_positions", new Set(), catalog, all)).toBe(false);
    expect(accountToolAvailable("get_equity_positions", equityArgs, catalog, selected)).toBe(true);
    expect(accountToolAvailable("get_crypto_positions", new Set(["rhs_account_number"]), catalog, selected)).toBe(false);
    expect(accountToolAvailable("get_crypto_positions", new Set(["rhs_account_number"]), catalog, all)).toBe(true);
    expect(accountToolAvailable("get_watchlists", new Set(), catalog, selected)).toBe(false);
    expect(accountToolAvailable("get_watchlists", new Set(), catalog, all)).toBe(true);
  });

  it("requires the linked crypto account for a portfolio that includes its balances", () => {
    const args = new Set(["account_number"]);
    expect(accountToolAvailable("get_portfolio", args, catalog, selected)).toBe(false);
    expect(accountToolAvailable("get_portfolio", args, catalog, choices(individual, individualCrypto))).toBe(true);
  });

  it("returns only the selected account aliases to the model", async () => {
    const text = await runAccountTool(server, "get_accounts", new Set(), {}, () => selected);
    expect(JSON.parse(text)).toEqual({ data: { accounts: [{ account_number: "2345", type: "Individual", kind: "equity" }] } });
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  it("fills the account, drops foreign rows and strips pagination when only a subset was selected", async () => {
    callTool.mockResolvedValueOnce(result({ positions: [
      { account_number: individual, symbol: "TEST", quantity: "4", raw_account: individual },
      { account_number: mcp, symbol: "OMIT", quantity: "11" },
      { symbol: "SCOPED", quantity: "2" },
    ] }));
    const text = await runAccountTool(server, "get_equity_positions", equityArgs, { nonzero: true, cursor: "other-account-page" }, () => selected);
    expect(callTool.mock.calls[1][0]).toEqual({ name: "get_equity_positions", arguments: { account_number: individual, nonzero: true } });
    expect(JSON.parse(text)).toEqual({ data: { account_number: "2345", positions: [
      { symbol: "TEST", quantity: "4" }, { symbol: "SCOPED", quantity: "2" },
    ] } });
  });

  it.each([mcp, "6789"])("refuses an unselected account before sending the read", async (number) => {
    await expect(runAccountTool(server, "get_equity_positions", equityArgs, { account_number: number }, () => selected))
      .rejects.toThrow(/unselected/);
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  it("asks which account to use when more than one is selected", async () => {
    await expect(runAccountTool(server, "get_equity_positions", equityArgs, {}, () => all))
      .rejects.toThrow(/Choose one/);
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  it("passes the matching brokerage account to crypto reads and masks result account fields", async () => {
    callTool.mockResolvedValueOnce(result({ results: [{ account_id: individualCrypto, key: `acct:${individual}` }] }));
    const text = await runAccountTool(server, "get_crypto_positions", new Set(["rhs_account_number"]), { rhs_account_number: "0123" }, () => all);
    expect(callTool.mock.calls[1][0]).toEqual({ name: "get_crypto_positions", arguments: { rhs_account_number: individual } });
    expect(JSON.parse(text)).toEqual({ data: { results: [{ account_id: "0123", key: "acct:2345" }] } });
  });

  it("blocks an unexpected result shape and suppresses provider error details", async () => {
    callTool.mockResolvedValueOnce(result({ other: mcp }));
    await expect(runAccountTool(server, "get_equity_positions", equityArgs, {}, () => selected))
      .rejects.toThrow(/unrecognized positions/);
    // The account list is reused from the first call, so the next reply is the read itself.
    callTool.mockResolvedValueOnce({ isError: true, content: [{ type: "text", text: individual }] });
    await expect(runAccountTool(server, "get_equity_positions", equityArgs, {}, () => selected))
      .rejects.toThrow(/^Robinhood refused get_equity_positions\./);
  });

  it("discards a response if its account was deselected during the call", async () => {
    const active = choices(individual);
    callTool.mockImplementationOnce(async () => {
      active.clear();
      return result({ positions: [{ symbol: "TEST", quantity: "4" }] });
    });
    await expect(runAccountTool(server, "get_equity_positions", equityArgs, {}, () => active))
      .rejects.toThrow(/selection changed/);
  });
});
