/**
 * StockFit marks a refused call `isError`, as it does for a tool outside the key's plan, and the
 * shared connector turns that into a failed call. The form of a quota refusal is not documented, so
 * this also catches one that arrives as an ordinary result: an error envelope, or plain text that is
 * not data. Left alone, such a body would be cached and indexed as evidence.
 */

import { isRecord } from "@/lib/utils";

/**
 * A plain-text refusal: one short notice. The length bound keeps a long text result, such as an
 * extracted filing item that mentions an import quota, from ever being read as one.
 */
const REFUSAL = /rate limit|quota|too many requests|limit (?:exceeded|reached)|not available on the|upgrade your plan/i;
const MAX_REFUSAL_LENGTH = 500;

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The failure a StockFit body reports, or null when it carries data. */
export function stockfitProblem(text: string): string | null {
  const body = text.trim();
  const payload = parse(body);
  if (payload === undefined) return body.length <= MAX_REFUSAL_LENGTH && REFUSAL.test(body) ? body : null;
  if (!isRecord(payload) || "data" in payload) return null;

  const error = payload.error;
  if (typeof error === "string") return error.trim() || null;
  if (isRecord(error)) {
    const message = typeof error.message === "string" ? error.message.trim() : "";
    return message || JSON.stringify(error).slice(0, MAX_REFUSAL_LENGTH);
  }
  return null;
}

/** Throws on a StockFit body that reports a failure, so it reaches the model as a failed call. */
export function assertStockfitData(toolName: string, text: string): void {
  const problem = stockfitProblem(text);
  if (problem) throw new Error(`StockFit ${toolName}: ${problem}`);
}
