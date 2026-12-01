import { errorResponse } from "@/app/api/http";
import { isSignedIn } from "@/lib/mcp/oauth";
import { accountChoices, loadRobinhoodAccounts } from "@/lib/providers/robinhood/accounts";
import { robinhoodPreset } from "@/lib/providers/robinhood/module";

export async function GET(request: Request): Promise<Response> {
  const server = robinhoodPreset({});
  try {
    const signedIn = isSignedIn(server);
    const accounts = signedIn ? accountChoices(await loadRobinhoodAccounts(server, request.signal)) : [];
    return Response.json({ signedIn, accounts }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
