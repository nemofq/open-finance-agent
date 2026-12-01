import { describe, expect, it } from "vitest";
import { GET } from "./route";

const callback = (query: string, headers: Record<string, string> = { host: "localhost:3000" }) =>
  GET(new Request(`http://localhost:3000/api/mcp/oauth/callback?${query}`, { headers }));

describe("MCP sign-in callback", () => {
  it("refuses a state this app did not start, and goes back to settings to say so", async () => {
    const res = await callback("state=forged&code=abc");
    expect(res.status).toBe(303);
    const location = new URL(res.headers.get("location") ?? "");
    expect(location.origin + location.pathname).toBe("http://localhost:3000/settings/providers");
    expect(location.searchParams.get("signIn")).toBe("error");
    expect(location.searchParams.get("message")).toMatch(/expired or was not started here/);
  });

  it("passes on the provider's own refusal", async () => {
    const res = await callback("error=access_denied&error_description=The+user+declined");
    expect(new URL(res.headers.get("location") ?? "").searchParams.get("message")).toBe("The user declined");
  });

  it("returns to the address the app was reached at behind a proxy", async () => {
    const res = await callback("state=forged&code=abc", { host: "127.0.0.1:3000", "x-forwarded-host": "box.example.ts.net:3000", "x-forwarded-proto": "https" });
    expect(new URL(res.headers.get("location") ?? "").origin).toBe("https://box.example.ts.net:3000");
  });
});
