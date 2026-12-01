import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mcpAuthDir } from "@/lib/paths";
import { endpointOf, isSignedIn, McpSignInProvider, readSignIn, SignInRequiredError, storedSignInProvider } from "./oauth";

const REDIRECT = "http://localhost:3000/api/mcp/oauth/callback";
const tokens = { access_token: "at-1", token_type: "Bearer", refresh_token: "rt-1" };

let home: string;
const previousHome = process.env.OFA_HOME;

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "ofa-mcp-sign-ins-"));
  process.env.OFA_HOME = home;
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.OFA_HOME;
  else process.env.OFA_HOME = previousHome;
  rmSync(home, { recursive: true, force: true });
});

describe("endpointOf", () => {
  it("keeps the host and path and drops the query and user info", () => {
    expect(endpointOf("https://mcp.example.test/mcp?apikey=SECRET#x")).toBe("https://mcp.example.test/mcp");
    expect(endpointOf("https://user:pass@mcp.example.test:8443/a/b")).toBe("https://mcp.example.test:8443/a/b");
    expect(endpointOf("not a url?apikey=SECRET")).toBe("not a url");
  });
});

describe("stored sign-ins", () => {
  it("never put a key from the URL into the file's name or contents", async () => {
    const server = { id: "vendor", name: "Vendor", transport: "http" as const, url: "https://mcp.example.test/mcp?apikey=SECRET" };
    await new McpSignInProvider(server, REDIRECT, { state: "s" }).saveTokens(tokens);

    const [file] = readdirSync(mcpAuthDir());
    expect(file).toBe("vendor-mcp_example_test_mcp.json");
    expect(readFileSync(path.join(mcpAuthDir(), file), "utf8")).not.toContain("SECRET");
    expect(isSignedIn(server)).toBe(true);
  });

  it("are not read back for a server at another address", async () => {
    const server = { id: "vendor", name: "Vendor", transport: "http" as const, url: "https://mcp.example.test/mcp" };
    await new McpSignInProvider(server, REDIRECT, { state: "s" }).saveTokens(tokens);
    expect(readSignIn({ ...server, url: "http://mcp.example.test/mcp" })).toBeUndefined();
    expect(readSignIn({ ...server, url: "https://other.example.test/mcp" })).toBeUndefined();
  });

  it("give a connection a provider only once tokens are on file, and never start a sign-in from one", async () => {
    const server = { id: "vendor", name: "Vendor", transport: "http" as const, url: "https://mcp.example.test/mcp" };
    expect(storedSignInProvider(server)).toBeUndefined();
    await new McpSignInProvider(server, REDIRECT, { state: "s" }).saveTokens(tokens);

    const provider = storedSignInProvider(server);
    expect(provider?.tokens()).toEqual(tokens);
    expect(() => provider?.redirectToAuthorization(new URL("https://auth.example.test/authorize"))).toThrow(SignInRequiredError);
  });

  it("register again when the app is reached at another address", async () => {
    const server = { id: "vendor", name: "Vendor", transport: "http" as const, url: "https://mcp.example.test/mcp" };
    await new McpSignInProvider(server, REDIRECT, { state: "s" }).saveClientInformation({ client_id: "c1" });
    expect(new McpSignInProvider(server, REDIRECT).clientInformation()).toEqual({ client_id: "c1" });
    expect(new McpSignInProvider(server, "https://box.example.ts.net:3000/api/mcp/oauth/callback").clientInformation()).toBeUndefined();
  });
});
