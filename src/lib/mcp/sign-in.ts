/**
 * The browser side of an MCP server sign-in. Settings asks to start one and gets the provider's
 * authorization URL; the browser goes there, the person signs in on the provider's own page, and
 * the provider sends the browser back to `/api/mcp/oauth/callback`, which finishes it here. The
 * part-way state (PKCE verifier, which server, where to go back to) lives in this process only,
 * for a few minutes: a sign-in interrupted by a restart is simply started again.
 */

import { randomBytes } from "node:crypto";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import type { McpServerConfig } from "@/lib/config/schema";
import { processSingleton } from "@/lib/process-state";
import { disconnect } from "./client";
import { canSignIn, McpSignInProvider, type PendingSignIn, removeSignIn } from "./oauth";

/** The path the provider sends the browser back to, under the app's own origin. */
export const CALLBACK_PATH = "/api/mcp/oauth/callback";

/** Long enough to read a provider's sign-in page and approve; a stale state is refused. */
const PENDING_TTL_MS = 15 * 60_000;

interface PendingFlow extends PendingSignIn {
  server: McpServerConfig;
  redirectUrl: string;
  /** The settings page to return to, a same-origin path. */
  returnTo: string;
  startedAt: number;
}

function pendingFlows(): Map<string, PendingFlow> {
  return processSingleton("mcp.pending-sign-ins", () => new Map<string, PendingFlow>());
}

function sweep(now: number): void {
  for (const [state, flow] of pendingFlows()) if (now - flow.startedAt > PENDING_TTL_MS) pendingFlows().delete(state);
}

/** Only a path on this app, so the callback can never be turned into a redirect elsewhere. */
export function safeReturnPath(value: unknown): string {
  return typeof value === "string" && /^\/settings(\/[A-Za-z0-9_-]+)*$/.test(value) ? value : "/settings/providers";
}

export type StartResult = { status: "signed-in" } | { status: "redirect"; authorizationUrl: string };

/**
 * Start signing in to `server`. A server whose stored tokens still work (or refresh) is already
 * signed in; otherwise the app registers itself with the provider if it has not yet, and the
 * result is the URL to send the browser to.
 */
export async function startSignIn(server: McpServerConfig, options: { origin: string; returnTo: string }): Promise<StartResult> {
  if (!canSignIn(server)) throw new Error(`${server.name} is not a remote server, so it has nothing to sign in to.`);
  const now = Date.now();
  sweep(now);

  const flow: PendingFlow = {
    state: randomBytes(24).toString("base64url"),
    server,
    redirectUrl: new URL(CALLBACK_PATH, options.origin).href,
    returnTo: safeReturnPath(options.returnTo),
    startedAt: now,
  };
  const provider = new McpSignInProvider(server, flow.redirectUrl, flow);
  const result = await auth(provider, { serverUrl: server.url });
  if (result === "AUTHORIZED") {
    await disconnect(server.id);
    return { status: "signed-in" };
  }
  if (!flow.authorizationUrl) throw new Error(`${server.name} did not offer a sign-in page.`);
  pendingFlows().set(flow.state, flow);
  return { status: "redirect", authorizationUrl: flow.authorizationUrl };
}

/** A callback whose state is unknown or expired: started elsewhere, replayed, or too old. */
export class UnknownSignInError extends Error {
  constructor() {
    super("This sign-in has expired or was not started here. Start it again from Settings.");
  }
}

/**
 * Finish a sign-in from the provider's callback: trade the code for tokens, store them, and drop
 * the server's open connection so the next one uses them. Returns the flow, for where to go back.
 */
export async function finishSignIn(state: string, code: string): Promise<{ server: McpServerConfig; returnTo: string }> {
  sweep(Date.now());
  const flow = pendingFlows().get(state);
  if (!flow) throw new UnknownSignInError();
  // One use only: a replayed callback finds nothing.
  pendingFlows().delete(state);

  const provider = new McpSignInProvider(flow.server, flow.redirectUrl, flow);
  const result = await auth(provider, { serverUrl: flow.server.url ?? "", authorizationCode: code });
  if (result !== "AUTHORIZED") throw new Error(`${flow.server.name} did not accept the sign-in.`);
  await disconnect(flow.server.id);
  return { server: flow.server, returnTo: flow.returnTo };
}

/** The flow a callback belongs to, without consuming it: for where to send a refused sign-in. */
export function pendingReturnPath(state: string | null): string {
  return (state && pendingFlows().get(state)?.returnTo) || "/settings/providers";
}

/** Forget a callback's flow after the provider reported an error instead of a code. */
export function abandonSignIn(state: string | null): void {
  if (state) pendingFlows().delete(state);
}

/** Sign out: forget the tokens and the registration, and close the open connection. */
export async function signOut(server: McpServerConfig): Promise<void> {
  removeSignIn(server);
  await disconnect(server.id);
}
