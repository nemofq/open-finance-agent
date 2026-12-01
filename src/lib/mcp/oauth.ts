/**
 * OAuth sign-in for MCP servers that ask for one, through the MCP SDK's `OAuthClientProvider`:
 * the server's authorization metadata is discovered, the app registers itself as a public client
 * (dynamic client registration, PKCE), the person signs in on the provider's own page, and the
 * tokens are kept here and refreshed by the SDK. `sign-in.ts` runs the browser flow; `client.ts`
 * hands a stored sign-in to every connection.
 *
 * One owner-only file per server under `mcp-sign-ins/`, named by the server id and its endpoint
 * (host and path), so a server at another address is a different sign-in and a token is never sent
 * to another server. The endpoint leaves out the query and any credentials in the URL: a key some
 * servers take there (Alpha Vantage's) never reaches a file name or a sign-in file.
 */

import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import type { OAuthClientProvider, OAuthDiscoveryState } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { isMissingFile, writeJsonFile } from "@/lib/atomic-write";
import type { McpServerConfig } from "@/lib/config/schema";
import { mcpAuthDir } from "@/lib/paths";

/** What a sign-in needs to know about its server. */
export type SignInServer = Pick<McpServerConfig, "id" | "name" | "transport" | "url">;

/** One server's sign-in as stored: its client registration, tokens and discovered endpoints. */
export interface StoredSignIn {
  /** The server's host and path (`endpointOf`), never its query or credentials. */
  endpoint: string;
  /** The redirect URI the client was registered with; a different one needs a new registration. */
  redirectUrl: string;
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  discovery?: OAuthDiscoveryState;
}

/**
 * The server needs the person to sign in, or to sign in again. The settings page branches on
 * `code`; the message is what the agent's log and the settings card show.
 */
export class SignInRequiredError extends Error {
  readonly code = "sign_in_required";

  constructor(server: Pick<SignInServer, "name">) {
    super(`${server.name} needs you to sign in. Open its card in Settings and choose Sign in.`);
  }
}

/** Only a remote server signs in; a local stdio server has its own credentials, if any. */
export function canSignIn(server: SignInServer): server is SignInServer & { url: string } {
  return server.transport === "http" && typeof server.url === "string" && server.url.length > 0;
}

/** Where a server lives, without the query or user info a URL may carry a key in. */
export function endpointOf(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return url.replace(/[?#].*$/, "").replace(/\/\/[^/@]*@/, "//");
  }
}

function fileSafe(text: string, max: number): string {
  return text.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, max);
}

function signInFile(server: SignInServer & { url: string }): string {
  const endpoint = endpointOf(server.url).replace(/^[a-z]+:\/\//i, "");
  return path.join(mcpAuthDir(), `${fileSafe(server.id, 64)}-${fileSafe(endpoint, 120)}.json`);
}

export function readSignIn(server: SignInServer): StoredSignIn | undefined {
  if (!canSignIn(server)) return undefined;
  try {
    const stored = JSON.parse(readFileSync(signInFile(server), "utf8")) as StoredSignIn;
    // A file written for another server is never read back, even if the names collide.
    return stored.endpoint === endpointOf(server.url) ? stored : undefined;
  } catch (err) {
    if (isMissingFile(err) || err instanceof SyntaxError) return undefined;
    throw err;
  }
}

async function writeSignIn(server: SignInServer & { url: string }, stored: StoredSignIn): Promise<void> {
  await writeJsonFile(signInFile(server), stored);
}

/** Forget a server's sign-in entirely: registration and tokens. */
export function removeSignIn(server: SignInServer): void {
  if (canSignIn(server)) rmSync(signInFile(server), { force: true });
}

/** Whether the person has signed in to this server and the tokens are still on file. */
export function isSignedIn(server: SignInServer): boolean {
  return readSignIn(server)?.tokens !== undefined;
}

/** A sign-in the browser is part-way through: the state it carries and what the callback needs. */
export interface PendingSignIn {
  state: string;
  codeVerifier?: string;
  authorizationUrl?: string;
}

/**
 * The SDK's view of one server's sign-in. Interactive while a person is signing in (`pending` is
 * set): it records where to send the browser and the PKCE verifier. Otherwise it only supplies and
 * refreshes stored tokens, and a server that wants a fresh sign-in gets a `SignInRequiredError`.
 */
export class McpSignInProvider implements OAuthClientProvider {
  private readonly server: SignInServer & { url: string };

  constructor(
    server: SignInServer,
    private readonly redirect: string,
    private readonly pending?: PendingSignIn,
  ) {
    if (!canSignIn(server)) throw new Error(`MCP server "${server.id}" is not a remote server, so it cannot sign in`);
    this.server = server;
  }

  get redirectUrl(): string {
    return this.redirect;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "Open Finance Agent",
      redirect_uris: [this.redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      // A local app cannot keep a client secret, so it registers as a public client and uses PKCE.
      token_endpoint_auth_method: "none",
    };
  }

  state(): string {
    if (!this.pending) throw new SignInRequiredError(this.server);
    return this.pending.state;
  }

  private stored(): StoredSignIn {
    return readSignIn(this.server) ?? { endpoint: endpointOf(this.server.url), redirectUrl: this.redirect };
  }

  private async update(change: (stored: StoredSignIn) => StoredSignIn): Promise<void> {
    await writeSignIn(this.server, change(this.stored()));
  }

  clientInformation(): OAuthClientInformationMixed | undefined {
    const stored = readSignIn(this.server);
    // A registration names its redirect URI; the app reached at another address registers again.
    return stored?.redirectUrl === this.redirect ? stored.client : undefined;
  }

  async saveClientInformation(client: OAuthClientInformationMixed): Promise<void> {
    await this.update((stored) => ({ ...stored, redirectUrl: this.redirect, client }));
  }

  tokens(): OAuthTokens | undefined {
    return readSignIn(this.server)?.tokens;
  }

  async saveTokens(tokens: OAuthTokens): Promise<void> {
    await this.update((stored) => ({ ...stored, tokens }));
  }

  redirectToAuthorization(authorizationUrl: URL): void {
    if (!this.pending) throw new SignInRequiredError(this.server);
    this.pending.authorizationUrl = authorizationUrl.href;
  }

  saveCodeVerifier(codeVerifier: string): void {
    if (!this.pending) throw new SignInRequiredError(this.server);
    this.pending.codeVerifier = codeVerifier;
  }

  codeVerifier(): string {
    if (!this.pending?.codeVerifier) throw new SignInRequiredError(this.server);
    return this.pending.codeVerifier;
  }

  async saveDiscoveryState(discovery: OAuthDiscoveryState): Promise<void> {
    await this.update((stored) => ({ ...stored, discovery }));
  }

  discoveryState(): OAuthDiscoveryState | undefined {
    return readSignIn(this.server)?.discovery;
  }

  /** The server said a credential is no longer good: drop it, so the next attempt starts clean. */
  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery"): Promise<void> {
    if (scope === "verifier") {
      if (this.pending) delete this.pending.codeVerifier;
      return;
    }
    if (scope === "all") {
      removeSignIn(this.server);
      return;
    }
    if (!readSignIn(this.server)) return;
    await this.update((stored) => {
      const next = { ...stored };
      if (scope === "client") delete next.client;
      if (scope === "tokens") delete next.tokens;
      if (scope === "discovery") delete next.discovery;
      return next;
    });
  }
}

/**
 * The provider a connection uses: present only once the person has signed in, so a server that
 * never asked for OAuth connects exactly as before.
 */
export function storedSignInProvider(server: SignInServer): McpSignInProvider | undefined {
  const stored = readSignIn(server);
  return stored?.tokens ? new McpSignInProvider(server, stored.redirectUrl) : undefined;
}
