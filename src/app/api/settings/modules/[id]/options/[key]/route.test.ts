import { beforeEach, expect, it, vi } from "vitest";
import { defaultConfig } from "@/lib/config/schema";
import { clearRobinhoodAccounts } from "@/lib/providers/robinhood/accounts";
import { individual, registration, sampleAccounts } from "@/lib/providers/robinhood/accounts.fixture";
import { GET } from "./route";

const callTool = vi.fn();
const auth = { signedIn: true };
vi.mock("@/lib/config/store", () => ({ readConfig: () => defaultConfig() }));
vi.mock("@/lib/mcp/client", () => ({ connect: async () => ({ callTool }) }));
vi.mock("@/lib/mcp/oauth", async (original) => ({
  ...(await original<typeof import("@/lib/mcp/oauth")>()),
  isSignedIn: () => auth.signedIn,
  readSignIn: () => auth.signedIn ? { tokens: {}, client: { client_id: registration } } : undefined,
}));

const options = (id: string, key: string) =>
  GET(new Request(`http://localhost/api/settings/modules/${id}/options/${key}`), { params: Promise.resolve({ id, key }) });

beforeEach(() => {
  clearRobinhoodAccounts();
  auth.signedIn = true;
  callTool.mockReset();
});

it("lists a module's runtime options, uncached and without full account numbers", async () => {
  callTool.mockResolvedValue({ content: [{ type: "text", text: JSON.stringify({ data: sampleAccounts }) }] });
  const response = await options("robinhood", "selectedAccounts");
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const text = await response.text();
  expect(text).not.toContain(individual);
  expect(JSON.parse(text).options).toHaveLength(4);
  expect(callTool).toHaveBeenCalledWith({ name: "get_accounts", arguments: {} }, undefined, expect.any(Object));
});

it("does not call Robinhood before sign-in", async () => {
  auth.signedIn = false;
  expect(await (await options("robinhood", "selectedAccounts")).json()).toEqual({ options: [], message: expect.stringContaining("Sign in") });
  expect(callTool).not.toHaveBeenCalled();
});

it("answers 404 for a field that lists no runtime options", async () => {
  expect((await options("robinhood", "allowTools")).status).toBe(404);
  expect((await options("edgar", "contact")).status).toBe(404);
  expect((await options("nope", "x")).status).toBe(404);
});
