import { abandonSignIn, finishSignIn, pendingReturnPath, UnknownSignInError } from "@/lib/mcp/sign-in";
import { errorMessage } from "@/lib/utils";
import { requestOrigin } from "@/app/api/mcp/sign-in";

/** Back to the settings page that started the sign-in, with its outcome for the page to show. */
function back(request: Request, path: string, outcome: Record<string, string>): Response {
  const url = new URL(path, requestOrigin(request));
  for (const [key, value] of Object.entries(outcome)) url.searchParams.set(key, value);
  return Response.redirect(url, 303);
}

/**
 * Where a provider sends the browser after the person signs in. The `state` must name a sign-in
 * this process started and has not finished; anything else is refused, so a link someone else made
 * cannot sign this app in to their account. A GET, as OAuth requires, that changes nothing unless
 * that state matches.
 */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const state = params.get("state");
  const code = params.get("code");
  const refused = params.get("error");

  if (refused || !state || !code) {
    const path = pendingReturnPath(state);
    abandonSignIn(state);
    const reason = params.get("error_description") || refused || "The provider sent no sign-in code.";
    return back(request, path, { signIn: "error", message: reason.slice(0, 300) });
  }

  const path = pendingReturnPath(state);
  try {
    const { server, returnTo } = await finishSignIn(state, code);
    return back(request, returnTo, { signIn: "ok", name: server.name });
  } catch (err) {
    const message = err instanceof UnknownSignInError ? err.message : `Sign-in failed: ${errorMessage(err)}`;
    return back(request, path, { signIn: "error", message: message.slice(0, 300) });
  }
}
