import type { McpServerConfig } from "@/lib/config/schema";
import { readConfig } from "@/lib/config/store";
import { errorResponse, jsonError } from "@/app/api/http";
import { beginSignIn, endSignIn, signInStatus } from "@/app/api/mcp/sign-in";

type Params = { params: Promise<{ id: string }> };

/** A saved server, so the sign-in goes to the URL that is stored, never one the page sends. */
async function savedServer(params: Params["params"]): Promise<McpServerConfig | Response> {
  const { id } = await params;
  return readConfig().mcp.servers.find((server) => server.id === id) ?? jsonError("Unknown MCP server", 404);
}

/** Whether the person has signed in to this MCP server. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const server = await savedServer(params);
    return server instanceof Response ? server : signInStatus(server);
  } catch (err) {
    return errorResponse(err);
  }
}

/** Start signing in: answers the provider page to send the browser to. */
export async function POST(request: Request, { params }: Params) {
  try {
    const server = await savedServer(params);
    return server instanceof Response ? server : await beginSignIn(request, server);
  } catch (err) {
    return errorResponse(err);
  }
}

/** Sign out: the tokens and the client registration are forgotten. */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const server = await savedServer(params);
    return server instanceof Response ? server : await endSignIn(server);
  } catch (err) {
    return errorResponse(err);
  }
}
