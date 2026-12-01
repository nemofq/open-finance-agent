import { readConfig } from "@/lib/config/store";
import { moduleConfig } from "@/lib/tools/config";
import type { ModuleOptions } from "@/lib/tools/contracts";
import { builtinModules } from "@/lib/tools/registry";
import { errorResponse, jsonError } from "@/app/api/http";

type Params = { params: Promise<{ id: string; key: string }> };

/**
 * The options of a module's settings field marked `optionsFromModule`, from the module's
 * `ui.options` and its saved config. Never cached: they can change with a sign-in.
 */
export async function GET(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id, key } = await params;
    const mod = builtinModules.find((candidate) => candidate.id === id);
    if (!mod) return jsonError(`Unknown module: ${id}`, 404);
    const field = mod.settings.find((candidate) => candidate.key === key);
    if (!field?.optionsFromModule || !mod.ui?.options) return jsonError(`${mod.name} lists no options for ${key}`, 404);
    const result: ModuleOptions = await mod.ui.options(key, moduleConfig(readConfig(), mod), request.signal);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
