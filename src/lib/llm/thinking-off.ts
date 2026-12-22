import { type Api, type ChatTemplateKwargValue, clampThinkingLevel, type Model } from "@earendil-works/pi-ai";
import { usesThinkingLevelById } from "@earendil-works/pi-ai/api/google-model-id";

/**
 * What a hosted model's request at thinking Off carries, for a run record. The agent sends no level
 * for Off, and each of pi-ai's wire APIs fills that in its own way: an effort (`"none"`, or `"high"`
 * where Anthropic manages the effort), a switch that turns thinking off (`disabled`), the lowest
 * level a Gemini model accepts, or nothing at all (`not sent`).
 *
 * This follows pi-ai 1.11's request builders, deciding as they do by API and model fields, and by a
 * model's id only where pi does (a Gemini model without the catalog's level-or-budget flag, Bedrock's
 * model family);
 * `thinking-off.test.ts` checks it
 * against the request pi builds for every model in its catalogs, so a pi upgrade that changes one
 * fails there.
 */
export function hostedOff(model: Model<Api>): string {
  const off = model.thinkingLevelMap?.off;
  switch (model.api) {
    case "anthropic-messages":
      // Off turns thinking off wherever the catalog allows it. A model that cannot turn it off and
      // whose effort pi manages thinks adaptively, at "high" when no level is sent.
      if (off !== null) return "disabled";
      return (model as Model<"anthropic-messages">).compat?.supportsMidConvoEffort ? `"high"` : "not sent";
    case "openai-responses":
      // pi leaves Copilot's Responses models to the server's default.
      if (model.provider === "github-copilot") return "not sent";
      return off === null ? "not sent" : `"${off ?? "none"}"`;
    case "azure-openai-responses":
    case "openai-codex-responses":
      return off === null ? "not sent" : `"${off ?? "none"}"`;
    case "mistral-conversations":
      return off ? `"${off}"` : "not sent";
    case "google-generative-ai":
    case "google-vertex": {
      // A Gemini model that cannot turn thinking off is sent the lowest level it accepts, unless pi
      // drives it by budget, which Off sets to zero.
      const floor = clampThinkingLevel(model, "off");
      if (floor === "off" || !usesGoogleThinkingLevel(model as Model<"google-generative-ai" | "google-vertex">)) return "disabled";
      const value = model.thinkingLevelMap?.[floor];
      return value ? `${floor} → "${value}"` : floor;
    }
    case "google-interactions": {
      // The Google AI Ultra plan's API, which the app does not offer but pi's catalog lists. It
      // has no switch for thinking: Off is the lowest level the model accepts, and nothing where
      // the catalog lets a model go without.
      const floor = clampThinkingLevel(model, "off");
      if (floor === "off") return "not sent";
      const value = model.thinkingLevelMap?.[floor];
      return value ? `${floor} → "${value}"` : floor;
    }
    case "openai-completions":
      return completionsOff(model as Model<"openai-completions">);
    case "bedrock-converse-stream":
      // Claude and GPT models are sent nothing at Off. The other families take a flat effort, sent
      // only where the catalog names one for Off (Kimi K3.1, which reasons at max without it).
      return !isBedrockClaudeOrGpt(model) && typeof off === "string" ? `"${off}"` : "not sent";
    default:
      return "not sent";
  }
}

/**
 * Whether pi drives a Gemini model by `thinkingLevel` rather than `thinkingBudget`: the catalog's
 * flag, which also covers ids without a version such as gemini-helium, else the model id. A copy of
 * `usesGoogleThinkingLevel` in pi-ai's `api/google-shared`, which loads the Google SDK with it.
 */
function usesGoogleThinkingLevel(model: Model<"google-generative-ai" | "google-vertex">): boolean {
  const format = model.compat?.thinkingConfig;
  return format !== undefined ? format === "level" : usesThinkingLevelById(model.id);
}

/**
 * Whether pi treats a Bedrock model as Claude or GPT, by its id and name: a copy of the family
 * checks in pi-ai's `api/bedrock-converse-stream`, which loads the AWS SDK with it.
 */
function isBedrockClaudeOrGpt(model: Model<Api>): boolean {
  const id = model.id.toLowerCase();
  const name = model.name.toLowerCase();
  const claude = id.includes("anthropic.claude") || id.includes("anthropic/claude") || name.includes("claude");
  return claude || [id, name].some((value) => value.includes("gpt-") || value.replace(/[\s_.:]+/g, "-").includes("gpt-"));
}

/** Chat Completions encodes Off by the model's thinking format, which pi detects when none is set. */
function completionsOff(model: Model<"openai-completions">): string {
  const off = model.thinkingLevelMap?.off;
  const { format, reasoningEffort } = completionsThinking(model);
  switch (format) {
    case "zai":
    case "qwen":
    case "qwen-chat-template":
    case "together":
      return "disabled";
    case "deepseek":
      return off === null ? "not sent" : "disabled";
    case "openrouter":
    case "string-thinking":
      return off === null ? "not sent" : `"${off ?? "none"}"`;
    case "chat-template":
      return templateOff(model.compat?.chatTemplateKwargs, off);
    case "baseten":
      if (reasoningEffort && typeof off === "string") return `"${off}"`;
      return templateOff(model.compat?.chatTemplateArgs, off);
    default:
      return reasoningEffort && typeof off === "string" ? `"${off}"` : "not sent";
  }
}

/** A chat template's values at Off: an effort named for off, else a thinking switch, else nothing. */
function templateOff(values: Record<string, ChatTemplateKwargValue> | undefined, off: string | null | undefined): string {
  const sent = Object.values(values ?? {}).flatMap((value) =>
    typeof value === "object" && value !== null && !value.omitWhenOff ? [value.$var] : []);
  if (typeof off === "string" && sent.includes("thinking.effort")) return `"${off}"`;
  return sent.includes("thinking.enabled") ? "disabled" : "not sent";
}

/**
 * pi's thinking format and `reasoning_effort` support for a Chat Completions model: the model's own
 * compat fields, else what pi detects from its provider id and base URL.
 */
function completionsThinking(model: Model<"openai-completions">): { format: string; reasoningEffort: boolean } {
  const { provider, baseUrl } = model;
  const is = (ids: string[], hosts: string[]) => ids.includes(provider) || hosts.some((host) => baseUrl.includes(host));
  const deepseek = provider === "deepseek" || baseUrl.toLowerCase().includes("deepseek.com");
  const zai = is(["zai", "zai-coding-cn"], ["api.z.ai", "open.bigmodel.cn"]);
  const together = is(["together"], ["api.together.ai", "api.together.xyz"]);
  const antLing = is(["ant-ling"], ["api.ant-ling.com"]);
  const detected = deepseek || antLing ? "deepseek" : zai ? "zai" : together ? "together"
    : is(["openrouter"], ["openrouter.ai"]) ? "openrouter" : "openai";
  const noEffort = zai || together || antLing || is(["xai"], ["api.x.ai"]) ||
    is(["moonshotai", "moonshotai-cn"], ["api.moonshot."]) ||
    is(["cloudflare-ai-gateway"], ["gateway.ai.cloudflare.com"]) || is(["nvidia"], ["integrate.api.nvidia.com"]);
  return {
    // pi still accepts "ant-ling" as a deprecated name for "deepseek".
    format: model.compat?.thinkingFormat === "ant-ling" ? "deepseek" : (model.compat?.thinkingFormat ?? detected),
    reasoningEffort: model.compat?.supportsReasoningEffort ?? !noEffort,
  };
}
