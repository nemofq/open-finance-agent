import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { McpServerConfig } from "@/lib/config/schema";
import { mcpAuthDir } from "@/lib/paths";
import { disconnect, listServerTools } from "./client";
import { isSignedIn, readSignIn, SignInRequiredError } from "./oauth";
import { CALLBACK_PATH, finishSignIn, safeReturnPath, signOut, startSignIn, UnknownSignInError } from "./sign-in";

/**
 * The whole sign-in against a real MCP server behind a small OAuth authorization server, both on
 * localhost, with the SDK's own client side: discovery, dynamic client registration, PKCE, the code
 * exchange, a call with the token, and a refresh once the token is refused.
 */

const APP_ORIGIN = "http://localhost:3000";

interface Grant {
  challenge: string;
  redirectUri: string;
  clientId: string;
}

const issued = {
  codes: new Map<string, Grant>(),
  accessTokens: new Set<string>(),
  refreshTokens: new Set<string>(),
  registrations: [] as { redirect_uris: string[]; token_endpoint_auth_method?: string }[],
  refreshes: 0,
};

let httpServer: Server;
let base: string;
let home: string;
const previousHome = process.env.OFA_HOME;

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

async function body(req: IncomingMessage): Promise<string> {
  let text = "";
  for await (const chunk of req) text += String(chunk);
  return text;
}

function token(prefix: string, into: Set<string>): string {
  const value = `${prefix}-${randomBytes(6).toString("hex")}`;
  into.add(value);
  return value;
}

function newTokens(res: ServerResponse): void {
  json(res, 200, {
    access_token: token("at", issued.accessTokens),
    token_type: "Bearer",
    expires_in: 3600,
    refresh_token: token("rt", issued.refreshTokens),
  });
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", base);
  if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
    json(res, 200, { resource: `${base}/mcp`, authorization_servers: [base], bearer_methods_supported: ["header"] });
    return;
  }
  if (url.pathname === "/.well-known/oauth-authorization-server") {
    json(res, 200, {
      issuer: base,
      authorization_endpoint: `${base}/authorize`,
      token_endpoint: `${base}/token`,
      registration_endpoint: `${base}/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
    return;
  }
  if (url.pathname === "/register" && req.method === "POST") {
    const registration = JSON.parse(await body(req)) as (typeof issued.registrations)[number];
    issued.registrations.push(registration);
    json(res, 201, { ...registration, client_id: `client-${issued.registrations.length}` });
    return;
  }
  if (url.pathname === "/token" && req.method === "POST") {
    const form = new URLSearchParams(await body(req));
    if (form.get("grant_type") === "authorization_code") {
      const grant = issued.codes.get(form.get("code") ?? "");
      issued.codes.delete(form.get("code") ?? "");
      const verified = grant && createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url") === grant.challenge;
      if (!grant || !verified || form.get("redirect_uri") !== grant.redirectUri || form.get("client_id") !== grant.clientId) {
        json(res, 400, { error: "invalid_grant" });
        return;
      }
      newTokens(res);
      return;
    }
    if (form.get("grant_type") === "refresh_token" && issued.refreshTokens.delete(form.get("refresh_token") ?? "")) {
      issued.refreshes++;
      newTokens(res);
      return;
    }
    json(res, 400, { error: "invalid_grant" });
    return;
  }
  if (url.pathname === "/mcp") {
    const bearer = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
    if (!issued.accessTokens.has(bearer)) {
      json(res, 401, { error: "invalid_token" }, {
        "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`,
      });
      return;
    }
    const mcp = new McpServer({ name: "fake-broker", version: "1.0.0" });
    mcp.registerTool("get_quote", { description: "A quote", annotations: { readOnlyHint: true } }, () => ({
      content: [{ type: "text", text: "100" }],
    }));
    mcp.registerTool("place_order", { description: "Places an order", annotations: { readOnlyHint: false } }, () => ({
      content: [{ type: "text", text: "placed" }],
    }));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await mcp.connect(transport);
    const text = req.method === "POST" ? await body(req) : "";
    await transport.handleRequest(req, res, text ? JSON.parse(text) : undefined);
    return;
  }
  json(res, 404, { error: "not_found" });
}

/** The person approves on the provider's page: the provider redirects back with a code. */
function approve(authorizationUrl: string): { state: string; code: string } {
  const url = new URL(authorizationUrl);
  const code = randomBytes(8).toString("hex");
  issued.codes.set(code, {
    challenge: url.searchParams.get("code_challenge") ?? "",
    redirectUri: url.searchParams.get("redirect_uri") ?? "",
    clientId: url.searchParams.get("client_id") ?? "",
  });
  return { state: url.searchParams.get("state") ?? "", code };
}

let server: McpServerConfig;

beforeAll(async () => {
  home = mkdtempSync(path.join(tmpdir(), "ofa-mcp-oauth-"));
  process.env.OFA_HOME = home;
  httpServer = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => json(res, 500, { error: String(error) }));
  });
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  server = { id: "broker", name: "Fake Broker", enabled: true, class: "data", transport: "http", url: `${base}/mcp` };
});

afterEach(async () => {
  await disconnect("broker");
});

afterAll(async () => {
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  if (previousHome === undefined) delete process.env.OFA_HOME;
  else process.env.OFA_HOME = previousHome;
  rmSync(home, { recursive: true, force: true });
});

describe("signing in to an MCP server", () => {
  it("asks for a sign-in before there is one", async () => {
    await expect(listServerTools(server)).rejects.toBeInstanceOf(SignInRequiredError);
    expect(isSignedIn(server)).toBe(false);
  });

  it("signs in through the provider's page and then connects with the token", async () => {
    const started = await startSignIn(server, { origin: APP_ORIGIN, returnTo: "/settings/providers" });
    if (started.status !== "redirect") throw new Error("expected a redirect to the provider");

    // The app registered itself as a public client with its own callback.
    expect(issued.registrations.at(-1)).toMatchObject({
      redirect_uris: [`${APP_ORIGIN}${CALLBACK_PATH}`],
      token_endpoint_auth_method: "none",
    });
    const authorize = new URL(started.authorizationUrl);
    expect(authorize.origin + authorize.pathname).toBe(`${base}/authorize`);
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");

    const { state, code } = approve(started.authorizationUrl);
    await expect(finishSignIn(state, code)).resolves.toMatchObject({ returnTo: "/settings/providers" });
    expect(isSignedIn(server)).toBe(true);

    const tools = await listServerTools(server);
    expect(tools).toEqual([
      { name: "get_quote", description: "A quote" },
      { name: "place_order", description: "Places an order", writes: true },
    ]);
  });

  it("keeps the sign-in owner-only on disk, apart from config.json", () => {
    const [file] = readdirSync(mcpAuthDir());
    expect(statSync(path.join(mcpAuthDir(), file)).mode & 0o777).toBe(0o600);
    expect(readSignIn(server)?.tokens?.access_token).toMatch(/^at-/);
  });

  it("refreshes a refused token on its own", async () => {
    issued.accessTokens.clear();
    const before = issued.refreshes;
    await expect(listServerTools(server)).resolves.toHaveLength(2);
    expect(issued.refreshes).toBe(before + 1);
  });

  it("refuses a callback it did not start, and the same callback twice", async () => {
    await expect(finishSignIn("made-up-state", "code")).rejects.toBeInstanceOf(UnknownSignInError);

    const started = await startSignIn({ ...server, id: "broker-2" }, { origin: APP_ORIGIN, returnTo: "/settings/providers" });
    if (started.status !== "redirect") throw new Error("expected a redirect to the provider");
    const { state, code } = approve(started.authorizationUrl);
    await finishSignIn(state, code);
    await expect(finishSignIn(state, code)).rejects.toBeInstanceOf(UnknownSignInError);
    await signOut({ ...server, id: "broker-2" });
  });

  it("asks again once the person signs out", async () => {
    await signOut(server);
    expect(isSignedIn(server)).toBe(false);
    await expect(listServerTools(server)).rejects.toBeInstanceOf(SignInRequiredError);
  });
});

describe("safeReturnPath", () => {
  it("keeps the callback on this app's settings pages", () => {
    expect(safeReturnPath("/settings/tools")).toBe("/settings/tools");
    expect(safeReturnPath("https://evil.example/settings")).toBe("/settings/providers");
    expect(safeReturnPath("//evil.example")).toBe("/settings/providers");
    expect(safeReturnPath("/settings/../chat")).toBe("/settings/providers");
  });
});
