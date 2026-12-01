import type { McpServerConfig } from "@/lib/config/schema";
import { readConfig } from "@/lib/config/store";
import { moduleConfig } from "@/lib/tools/config";
import { builtinModules } from "@/lib/tools/registry";
import { errorResponse, jsonError } from "@/app/api/http";
import { beginSignIn, endSignIn, signInStatus } from "@/app/api/mcp/sign-in";

type Params = { params: Promise<{ id: string }> };

/** The server a module signs in to, from its saved config. */
async function moduleServer(params: Params["params"]): Promise<McpServerConfig | Response> {
  const { id } = await params;
  const mod = builtinModules.find((candidate) => candidate.id === id);
  if (!mod) return jsonError(`Unknown module: ${id}`, 404);
  if (!mod.signInServer) return jsonError(`${mod.name} has no sign-in`, 400);
  return mod.signInServer(moduleConfig(readConfig(), mod));
}

/** Whether the person has signed in to this module's server. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const server = await moduleServer(params);
    return server instanceof Response ? server : signInStatus(server);
  } catch (err) {
    return errorResponse(err);
  }
}

/** Start signing in: answers the provider page to send the browser to. */
export async function POST(request: Request, { params }: Params) {
  try {
    const server = await moduleServer(params);
    return server instanceof Response ? server : await beginSignIn(request, server);
  } catch (err) {
    return errorResponse(err);
  }
}

/** Sign out: the tokens and the client registration are forgotten. */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const server = await moduleServer(params);
    return server instanceof Response ? server : await endSignIn(server);
  } catch (err) {
    return errorResponse(err);
  }
}
