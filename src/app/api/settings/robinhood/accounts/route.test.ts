import { beforeEach, expect, it, vi } from "vitest";
import { individual, registration, sampleAccounts } from "@/lib/providers/robinhood/accounts.fixture";
import { GET } from "./route";

const callTool = vi.fn();
const auth = { signedIn: true };
vi.mock("@/lib/mcp/client", () => ({ connect: async () => ({ callTool }) }));
vi.mock("@/lib/mcp/oauth", async (original) => ({
  ...(await original<typeof import("@/lib/mcp/oauth")>()),
  isSignedIn: () => auth.signedIn,
  readSignIn: () => auth.signedIn ? { tokens: {}, client: { client_id: registration } } : undefined,
}));

const request = () => new Request("http://localhost/api/settings/robinhood/accounts");

beforeEach(() => {
  auth.signedIn = true;
  callTool.mockReset();
});

it("loads account choices independently of chat-tool settings and never returns the full number", async () => {
  callTool.mockResolvedValue({ content: [{ type: "text", text: JSON.stringify({ data: sampleAccounts }) }] });
  const response = await GET(request());
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const text = await response.text();
  expect(text).not.toContain(individual);
  expect(JSON.parse(text)).toMatchObject({ signedIn: true, accounts: [{ lastFour: "2345" },
    { lastFour: "0123" }, { lastFour: "6789" }, { lastFour: "0456" }] });
  expect(callTool).toHaveBeenCalledWith({ name: "get_accounts", arguments: {} }, undefined, expect.any(Object));
});

it("does not call Robinhood before sign-in", async () => {
  auth.signedIn = false;
  expect(await (await GET(request())).json()).toEqual({ signedIn: false, accounts: [] });
  expect(callTool).not.toHaveBeenCalled();
});
