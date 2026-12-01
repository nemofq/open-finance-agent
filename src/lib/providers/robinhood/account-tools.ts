import type { McpServerConfig } from "@/lib/config/schema";
import { isRecord } from "@/lib/utils";
import { loadRobinhoodAccounts, readAccountTool, type RobinhoodAccount } from "./accounts";

const argumentsByTool: Readonly<Record<string, string>> = {
  get_portfolio: "account_number",
  get_equity_positions: "account_number",
  get_equity_tax_lots: "account_number",
  get_equity_orders: "account_number",
  get_realized_pnl: "account_number",
  get_pnl_trade_history: "account_number",
  get_option_positions: "account_number",
  get_option_orders: "account_number",
  get_crypto_positions: "rhs_account_number",
  get_crypto_orders: "rhs_account_number",
  get_crypto_tax_lots: "rhs_account_number",
};

const accountSelector = /^(?:(?:rhs|rhc)_)?account_(?:number|id)$/;

const equityFields = ["symbol", "quantity", "intraday_quantity", "average_buy_price",
  "shares_available_for_sells", "shares_held_for_sells", "shares_held_for_stock_grants",
  "shares_held_for_options_events", "shares_held_for_asset_transfer", "shares_pending_from_options_events", "type"];
const portfolioFields = ["total_value", "equity_value", "options_value", "futures_value",
  "event_contracts_value", "crypto_value", "cash", "pending_deposits", "mutual_funds_value", "fixed_income_value", "currency"];

function selectedAccounts(accounts: readonly RobinhoodAccount[], choices: ReadonlySet<string>) {
  return accounts.filter((account) => choices.has(account.value));
}

function accountCandidates(name: string, selected: readonly RobinhoodAccount[]) {
  const kind = argumentsByTool[name] === "rhs_account_number" ? "crypto" : "equity";
  return selected.filter((account) => account.kind === kind);
}

export function accountToolDescription(
  name: string, description: string, all: readonly RobinhoodAccount[], choices: ReadonlySet<string>,
): string {
  if (name === "get_accounts") return "List the Robinhood accounts selected in Settings, by type and last four digits.";
  if (!argumentsByTool[name]) return description;
  const selected = selectedAccounts(all, choices);
  const accounts = accountCandidates(name, selected).filter((account) =>
    name !== "get_portfolio" || portfolioAllowed(account, all, selected));
  const aliases = accounts.map(({ lastFour, type }) => `${type} ending in ${lastFour}`).join(", ");
  return `${description} Use the last four digits for the account argument. Allowed accounts: ${aliases}.`;
}

export function accountToolAvailable(
  name: string, accepts: ReadonlySet<string>, accounts: readonly RobinhoodAccount[], choices: ReadonlySet<string>,
): boolean {
  const selected = selectedAccounts(accounts, choices);
  if (!selected.length) return false;
  if (name === "get_accounts") return accepts.size === 0;
  const arg = argumentsByTool[name];
  if (arg && !accepts.has(arg)) return false;
  if ([...accepts].some((key) => key !== arg && accountSelector.test(key))) return false;
  const candidates = accountCandidates(name, selected);
  if (name === "get_equity_positions") return candidates.length > 0;
  if (name === "get_portfolio") return candidates.some((account) => portfolioAllowed(account, accounts, selected));
  // Some account results use opaque cursors, aggregate across accounts, or have no account tag.
  return selected.length === accounts.length && (!arg || candidates.length > 0);
}

function portfolioAllowed(account: RobinhoodAccount, all: readonly RobinhoodAccount[], selected: readonly RobinhoodAccount[]) {
  return all.every((other) => other.kind !== "crypto" || other.brokerageNumber !== account.brokerageNumber || selected.includes(other));
}

function chooseAccount(candidates: readonly RobinhoodAccount[], argument: unknown): RobinhoodAccount {
  if (argument === undefined || argument === "") {
    if (candidates.length === 1) return candidates[0];
    throw new Error("Choose one of the allowed Robinhood accounts by its last four digits.");
  }
  const matches = candidates.filter(({ number, lastFour }) => argument === number || argument === lastFour);
  if (matches.length !== 1) throw new Error("Robinhood account is unselected or ambiguous. Use an allowed account from Settings.");
  return matches[0];
}

function stringFields(object: Record<string, unknown>, keys: readonly string[]): Record<string, string> {
  return Object.fromEntries(keys.flatMap((key) => typeof object[key] === "string" ? [[key, object[key]]] : []));
}

function matchesAccount(row: Record<string, unknown>, owner: RobinhoodAccount): boolean {
  return (!("account_number" in row) || row.account_number === owner.number) &&
    (!("rhs_account_number" in row) || row.rhs_account_number === owner.brokerageNumber) &&
    (!("account_id" in row) || row.account_id === owner.number || row.account_id === owner.brokerageNumber) &&
    !("rhc_account_number" in row);
}

function scopedPositions(data: Record<string, unknown>, owner: RobinhoodAccount) {
  if (!Array.isArray(data.positions) || !matchesAccount(data, owner)) {
    throw new Error("Robinhood returned an unrecognized positions response.");
  }
  const positions = data.positions.flatMap((row) => {
    if (!isRecord(row) || typeof row.symbol !== "string" || typeof row.quantity !== "string") {
      throw new Error("Robinhood returned an unrecognized position.");
    }
    if (!matchesAccount(row, owner)) return [];
    return [stringFields(row, equityFields)];
  });
  return { account_number: owner.lastFour, positions, ...(data.next_cursor ? { incomplete: true } : {}) };
}

function scopedPortfolio(data: Record<string, unknown>, owner: RobinhoodAccount) {
  if (typeof data.total_value !== "string" || !matchesAccount(data, owner)) {
    throw new Error("Robinhood returned an unrecognized portfolio response.");
  }
  const buyingPower = isRecord(data.buying_power) ? stringFields(data.buying_power, ["buying_power", "unleveraged_buying_power", "display_currency"]) : undefined;
  const cryptoBuyingPower = isRecord(data.crypto_buying_power) ? stringFields(data.crypto_buying_power, ["buying_power"]) : undefined;
  return { ...stringFields(data, portfolioFields), account_number: owner.lastFour, buying_power: buyingPower, crypto_buying_power: cryptoBuyingPower };
}

/** All-account tools may use account numbers as JSON keys, scalar values or parts of strings. */
function maskNumbers(value: unknown, accounts: readonly RobinhoodAccount[]): unknown {
  const numbers = [...new Set(accounts.flatMap(({ number, brokerageNumber }) => [number, brokerageNumber]))]
    .sort((left, right) => right.length - left.length);
  const mask = (text: string) => numbers.reduce((out, number) => out.replaceAll(number, number.slice(-4)), text);
  function visit(item: unknown): unknown {
    if (typeof item === "string") return mask(item);
    if (typeof item === "number" && numbers.includes(String(item))) return String(item).slice(-4);
    if (Array.isArray(item)) return item.map(visit);
    if (!isRecord(item)) return item;
    return Object.fromEntries(Object.entries(item).map(([key, entry]) => [
      mask(key),
      /(?:^|_)account_(?:number|id)$/.test(key) && (typeof entry === "string" || typeof entry === "number")
        ? String(entry).slice(-4) : visit(entry),
    ]));
  }
  return visit(value);
}

/** The full account number is added only to the broker request, after the model call is recorded. */
export async function runAccountTool(
  server: McpServerConfig, name: string, accepts: ReadonlySet<string>, args: Record<string, unknown>,
  getChoices: () => ReadonlySet<string>, signal?: AbortSignal,
): Promise<string> {
  if (!getChoices().size) throw new Error("Select a Robinhood account in Settings before querying account data.");
  const accounts = await loadRobinhoodAccounts(server, signal);
  const choices = getChoices();
  if (!accountToolAvailable(name, accepts, accounts, choices)) {
    throw new Error("This Robinhood tool is unavailable for the currently selected accounts.");
  }
  const selected = selectedAccounts(accounts, choices);
  const arg = argumentsByTool[name];
  if (Object.keys(args).some((key) => key !== arg && accountSelector.test(key))) {
    throw new Error("Robinhood received an unexpected account argument.");
  }
  let owner: RobinhoodAccount | undefined;
  if (arg) {
    const candidates = accountCandidates(name, selected).filter((account) =>
      name !== "get_portfolio" || portfolioAllowed(account, accounts, selected));
    owner = chooseAccount(candidates, args[arg]);
  }
  let data: unknown;
  if (name === "get_accounts") {
    data = { accounts: selected.map(({ lastFour, type, kind }) => ({ account_number: lastFour, type, kind })) };
  } else {
    const request = Object.fromEntries(Object.entries(args).filter(([key]) => accepts.has(key)));
    // A cursor can encode an account chosen in an earlier call. Only all-account reads may reuse it.
    if (selected.length !== accounts.length) delete request.cursor;
    if (arg && owner) request[arg] = arg === "rhs_account_number" ? owner.brokerageNumber : owner.number;
    const result = await readAccountTool(server, name, request, signal);
    data = owner && name === "get_equity_positions" ? scopedPositions(result, owner) :
      owner && name === "get_portfolio" ? scopedPortfolio(result, owner) : result;
  }
  const current = getChoices();
  if (selected.some(({ value }) => !current.has(value))) throw new Error("Robinhood account selection changed during this query. Try again.");
  return JSON.stringify({ data: maskNumbers(data, accounts) });
}
