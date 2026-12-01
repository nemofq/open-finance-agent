import { createHmac } from "node:crypto";
import type { McpServerConfig } from "@/lib/config/schema";
import { connect } from "@/lib/mcp/client";
import { readSignIn, SignInRequiredError } from "@/lib/mcp/oauth";
import { processSingleton } from "@/lib/process-state";
import { isRecord } from "@/lib/utils";

export const ROBINHOOD_ACCOUNTS_SETTING = "selectedAccounts";

export interface AccountChoice {
  value: string;
  lastFour: string;
  type: string;
}

interface RobinhoodAccount extends AccountChoice {
  number: string;
  // Robinhood takes the associated securities account number on its crypto tools.
  brokerageNumber: string;
  kind: "equity" | "crypto";
}

const accountNumber = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9]{5,32}$/.test(value);
const shapeError = () => new Error("Robinhood returned an unrecognized account response.");

export function accountData(text: string): Record<string, unknown> {
  let response: unknown;
  try {
    response = JSON.parse(text);
  } catch {
    throw shapeError();
  }
  if (!isRecord(response) || !isRecord(response.data)) throw shapeError();
  return response.data;
}

export function parseAccounts(data: Record<string, unknown>, clientId: string): RobinhoodAccount[] {
  if (!Array.isArray(data.accounts)) throw shapeError();
  const accounts: RobinhoodAccount[] = [];
  const add = (number: string, brokerageNumber: string, kind: RobinhoodAccount["kind"], type: string) => {
    const value = createHmac("sha256", clientId).update(JSON.stringify([kind, number, brokerageNumber])).digest("base64url");
    accounts.push({ value, number, brokerageNumber, lastFour: number.slice(-4), type, kind });
  };
  for (const row of data.accounts) {
    if (!isRecord(row) || !accountNumber(row.account_number) || !accountNumber(row.rhs_account_number)) throw shapeError();
    const rawType = row.brokerage_account_type;
    const type = row.agentic_allowed === true ? "MCP" :
      rawType === "individual" ? "Individual" :
      rawType === "joint" ? "Joint" :
      rawType === "ira" ? "IRA" : "Brokerage";
    add(row.account_number, row.rhs_account_number, "equity", type);
    if (accountNumber(row.rhc_account_number)) {
      add(row.rhc_account_number, row.rhs_account_number, "crypto", `${type} · Crypto`);
    } else if (row.rhc_account_number !== null && row.rhc_account_number !== undefined && row.rhc_account_number !== "") {
      throw shapeError();
    }
  }
  if (new Set(accounts.map(({ value }) => value)).size !== accounts.length) throw shapeError();
  return accounts;
}

export async function readAccountTool(
  server: McpServerConfig, name: string, args: Record<string, unknown>, signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const client = await connect(server);
  // Upstream errors may echo full account numbers. Surface the operation without the reply.
  const result = await client.callTool({ name, arguments: args }, undefined, { signal }).catch(() => {
    if (signal?.aborted) signal.throwIfAborted();
    throw new Error(`Robinhood could not complete ${name}. Check the connection in Settings and try again.`);
  });
  const content = result.content;
  if (result.isError) throw new Error(`Robinhood refused ${name}. Check the connection in Settings and try again.`);
  if (!Array.isArray(content) || content.length !== 1 || content[0]?.type !== "text" || typeof content[0].text !== "string") {
    throw shapeError();
  }
  return accountData(content[0].text);
}

/** How long an account list is reused: building a turn's tools and each account call would otherwise ask again. */
const ACCOUNTS_TTL_MS = 5 * 60_000;

/**
 * The last account list per client registration, in memory only: it holds full account numbers,
 * so it never goes to the cache folder. A new sign-in is a new registration, so it never sees
 * another sign-in's list.
 */
function accountCache(): Map<string, { at: number; accounts: RobinhoodAccount[] }> {
  return processSingleton("robinhood.accounts", () => new Map<string, { at: number; accounts: RobinhoodAccount[] }>());
}

/** Forget every cached account list; tests start from none. */
export function clearRobinhoodAccounts(): void {
  accountCache().clear();
}

export async function loadRobinhoodAccounts(
  server: McpServerConfig, signal?: AbortSignal, options: { fresh?: boolean } = {},
): Promise<RobinhoodAccount[]> {
  const signIn = readSignIn(server);
  if (!signIn?.tokens || !signIn.client?.client_id) throw new SignInRequiredError(server);
  const clientId = signIn.client.client_id;
  const cached = accountCache().get(clientId);
  if (!options.fresh && cached && Date.now() - cached.at < ACCOUNTS_TTL_MS) return cached.accounts;
  const accounts = parseAccounts(await readAccountTool(server, "get_accounts", {}, signal), clientId);
  accountCache().set(clientId, { at: Date.now(), accounts });
  return accounts;
}

export function accountChoices(accounts: readonly RobinhoodAccount[]): AccountChoice[] {
  return accounts.map(({ value, lastFour, type }) => ({ value, lastFour, type }));
}

export type { RobinhoodAccount };
