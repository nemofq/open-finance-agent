import { z } from "zod";
import type { McpServerConfig } from "@/lib/config/schema";
import { canSignIn, isSignedIn } from "@/lib/mcp/oauth";
import { signOut, startSignIn } from "@/lib/mcp/sign-in";
import { errorResponse, jsonError, readJson } from "@/app/api/http";

// Shared by the sign-in routes of MCP servers and of modules. Not a route: only a `route.ts` is served.

/** What a sign-in status read answers. */
export interface SignInStatus {
  signedIn: boolean;
}

/** What starting a sign-in answers: already signed in, or where to send the browser. */
export type SignInStart = { status: "signed-in" } | { status: "redirect"; authorizationUrl: string };

const startSchema = z.object({ returnTo: z.string().optional() });

/**
 * The origin the browser reached this app at, which the provider sends it back to. A reverse proxy
 * (Tailscale Serve) forwards the host it was reached at; otherwise the request's own.
 */
export function requestOrigin(request: Request): string {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host");
  if (!host) return new URL(request.url).origin;
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || new URL(request.url).protocol.replace(":", "");
  return `${proto}://${host}`;
}

function remote(server: McpServerConfig): Response | null {
  return canSignIn(server) ? null : jsonError(`${server.name} is not a remote server, so it has nothing to sign in to.`, 400);
}

export function signInStatus(server: McpServerConfig): Response {
  return remote(server) ?? Response.json({ signedIn: isSignedIn(server) } satisfies SignInStatus);
}

export async function beginSignIn(request: Request, server: McpServerConfig): Promise<Response> {
  try {
    const refused = remote(server);
    if (refused) return refused;
    const { returnTo } = await readJson(request, startSchema);
    const result = await startSignIn(server, { origin: requestOrigin(request), returnTo: returnTo ?? "/settings/providers" });
    return Response.json(result satisfies SignInStart);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function endSignIn(server: McpServerConfig): Promise<Response> {
  try {
    const refused = remote(server);
    if (refused) return refused;
    await signOut(server);
    return new Response(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
