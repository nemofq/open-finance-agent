import type { LlmProviderType } from "@/lib/config/schema";
import type { PiBackedType } from "./providers/pi-backed";
import type { LlmModelInfo } from "./types";

/**
 * Models pi dropped from its catalog in favour of a true successor: the same family and tier under
 * a new id. The default model and standalone scheduled tasks saved on one are moved to its successor
 * at startup (`model-rewrite.ts`); a started chat never is.
 *
 * Every id an upgrade removes is decided here: a successor gets a row, and a model without one is
 * retired and gets none, so a ref to it stays `model_missing` and nothing stands in for it.
 * `scripts/pi-catalog-diff.mjs` lists the removed ids, and `model-aliases.test.ts` keeps each
 * `from` out of the installed catalog and each `to` in it.
 */
export interface ModelAlias {
  type: PiBackedType;
  from: string;
  /** How the catalog last described `from`; pi no longer knows it, and the notice in Settings › LLM shows it. */
  name: string;
  pricing: LlmModelInfo["pricing"];
  to: string;
}

export const modelAliases: readonly ModelAlias[] = [
  // pi-ai 0.85.1 → 0.99.1. Retired without a successor: openai-codex gpt-5.4 and gpt-5.4-mini.
  { type: "deepseek", from: "deepseek-v4-flash", name: "DeepSeek V4 Flash", pricing: { input: 0.14, output: 0.28 }, to: "deepseek-flash" },
  { type: "deepseek", from: "deepseek-v4-flash-vision-exp", name: "DeepSeek V4 Flash Vision Exp", pricing: { input: 0.14, output: 0.28 }, to: "deepseek-flash" },
  { type: "opencode", from: "mimo-v2.5-free", name: "MiMo V2.5 Free", pricing: { input: 0, output: 0 }, to: "mimo-v2.6-flash-free" },
  // pi-ai 0.99.1 → 1.1.0. Cloudflare AI Gateway's Claude ids moved from dots to dashes. Retired
  // without a successor: together gemma-4-31B-it and gpt-oss-20b, opencode-go space-bunny-free
  // (the paid space-bunny is a different tier), and vercel-ai-gateway deepseek-v3.1-terminus,
  // ling-3.0-flash-sante-free, kimi-k2-thinking and step-3.5-flash.
  { type: "cloudflare-ai-gateway", from: "claude-fable-5.1", name: "Claude Fable 5.1", pricing: { input: 10, output: 50 }, to: "claude-fable-5-1" },
  { type: "cloudflare-ai-gateway", from: "claude-haiku-4.5", name: "Claude Haiku 4.5 (latest)", pricing: { input: 1, output: 5 }, to: "claude-haiku-4-5" },
  { type: "cloudflare-ai-gateway", from: "claude-opus-4.5", name: "Claude Opus 4.5 (latest)", pricing: { input: 5, output: 25 }, to: "claude-opus-4-5" },
  { type: "cloudflare-ai-gateway", from: "claude-opus-4.6", name: "Claude Opus 4.6", pricing: { input: 5, output: 25 }, to: "claude-opus-4-6" },
  { type: "cloudflare-ai-gateway", from: "claude-opus-4.7", name: "Claude Opus 4.7", pricing: { input: 5, output: 25 }, to: "claude-opus-4-7" },
  { type: "cloudflare-ai-gateway", from: "claude-opus-4.8", name: "Claude Opus 4.8", pricing: { input: 5, output: 25 }, to: "claude-opus-4-8" },
  { type: "cloudflare-ai-gateway", from: "claude-opus-5.5", name: "Claude Opus 5.5", pricing: { input: 4, output: 20 }, to: "claude-opus-5-5" },
  { type: "cloudflare-ai-gateway", from: "claude-sonnet-4.6", name: "Claude Sonnet 4.6", pricing: { input: 3, output: 15 }, to: "claude-sonnet-4-6" },
  // pi-ai 1.1.0 → 1.2.0: nothing renamed. Retired without a successor: google-vertex
  // gemini-flash-latest and gemini-flash-lite-latest (moving aliases, not one model), opencode
  // fledge-alpha-free, and vercel-ai-gateway alibaba/qwen-3.6-max-preview,
  // qwen3-235b-a22b-thinking, qwen3-coder-plus, qwen3-max, qwen3-max-preview,
  // qwen3-vl-235b-a22b-instruct, qwen3-vl-thinking, anthropic/claude-3-haiku and claude-opus-4.
  // pi-ai 1.2.0 → 1.3.0. Retired without a successor: nvidia moonshotai/kimi-k3, opencode
  // exo-free, ling-3.0-flash-fin-free and ling-3.1-flash-free, and vercel-ai-gateway
  // inclusionai/ling-3.1-flash-free (the paid Ling 3.1 Flash is a different tier).
  { type: "nvidia", from: "nvidia/nemotron-3-super-120b-a12b", name: "Nemotron 3 Super", pricing: { input: 0.2, output: 0.8 }, to: "nvidia/nemotron-3.5-super-vl-120b-a12b" },
  { type: "opencode-go", from: "deepseek-v4-flash", name: "DeepSeek V4 Flash", pricing: { input: 0.15, output: 0.6 }, to: "deepseek-v4.1-flash" },
  { type: "opencode-go", from: "deepseek-v4-flash-vision-exp", name: "DeepSeek V4 Flash Vision Exp", pricing: { input: 0.15, output: 0.6 }, to: "deepseek-v4.1-flash" },
  { type: "opencode-go", from: "minimax-m2.7", name: "MiniMax-M2.7", pricing: { input: 0.3, output: 1.2 }, to: "minimax-m3" },
  { type: "opencode-go", from: "grok-4.6", name: "Grok 4.6", pricing: { input: 2, output: 6 }, to: "grok-4.7" },
  // pi-ai 1.3.0 → 1.4.0. Retired without a successor: azure and openai gpt-5.2-chat-latest and
  // gpt-5.3-chat-latest (moving aliases); baseten Kimi K2.5, K2.6 and K2.7 Code (Kimi K3 is a
  // different tier), Nemotron Super, inkling, inkling-small and GLM-4.7; github-copilot
  // kimi-k2.7-code, gpt-5-mini, gpt-5.4, gpt-5.4-mini and gpt-5.5; mistral open-mistral-7b,
  // open-mixtral-8x7b and open-mixtral-8x22b; openai-codex gpt-5.5 and gpt-5.3-codex-spark, which
  // the Codex backend rejects for ChatGPT accounts; opencode claude-sonnet-4, cat-jam-free,
  // space-bunny-free, step-5-preview-free and muse-spark-1.3-contributor-free, so the
  // muse-spark-1.2 row above it went too; opencode-go cat-jam-free, space-bunny and
  // step-5-preview-free (the paid step-5-preview is a different tier); together Llama 3.3 70B,
  // nemotron-3-ultra-550b-a55b and Qwen 2.5 7B; and vercel-ai-gateway anthropic/claude-sonnet-4
  // and stealth/cat-jam.
  { type: "baseten", from: "deepseek-ai/DeepSeek-V4-Pro", name: "DeepSeek V4 Pro", pricing: { input: 1.74, output: 3.48 }, to: "deepseek-ai/DeepSeek-V4-Pro-0813" },
  { type: "baseten", from: "zai-org/GLM-5", name: "GLM 5", pricing: { input: 0.95, output: 3.15 }, to: "zai-org/GLM-5.3" },
  { type: "baseten", from: "zai-org/GLM-5.1", name: "GLM 5.1", pricing: { input: 1.3, output: 4.3 }, to: "zai-org/GLM-5.3" },
  { type: "github-copilot", from: "claude-opus-4.7", name: "Claude Opus 4.7", pricing: { input: 5, output: 25 }, to: "claude-opus-4.8" },
  { type: "opencode", from: "deepseek-v4-flash-vision-exp", name: "DeepSeek V4 Flash Vision Exp", pricing: { input: 0.14, output: 0.28 }, to: "deepseek-v4.1-flash" },
  { type: "together", from: "deepseek-ai/DeepSeek-V4-Flash-0731", name: "DeepSeek V4 Flash 0731", pricing: { input: 0.14, output: 0.28 }, to: "deepseek-ai/DeepSeek-V4.1-Flash" },
  { type: "xiaomi", from: "mimo-v2.5", name: "MiMo-V2.5", pricing: { input: 0.14, output: 0.28 }, to: "mimo-v2.6-flash" },
  { type: "xiaomi", from: "mimo-v2.5-pro", name: "MiMo-V2.5-Pro", pricing: { input: 0.435, output: 0.87 }, to: "mimo-v2.6-pro" },
  { type: "xiaomi", from: "mimo-v2.5-pro-ultraspeed", name: "MiMo-V2.5-Pro-UltraSpeed", pricing: { input: 1.305, output: 2.61 }, to: "mimo-v2.6-pro-ultraspeed" },
  { type: "xiaomi-token-plan-ams", from: "mimo-v2.5", name: "MiMo-V2.5", pricing: { input: 0, output: 0 }, to: "mimo-v2.6-flash" },
  { type: "xiaomi-token-plan-ams", from: "mimo-v2.5-pro", name: "MiMo-V2.5-Pro", pricing: { input: 0, output: 0 }, to: "mimo-v2.6-pro" },
  { type: "xiaomi-token-plan-cn", from: "mimo-v2.5", name: "MiMo-V2.5", pricing: { input: 0, output: 0 }, to: "mimo-v2.6-flash" },
  { type: "xiaomi-token-plan-cn", from: "mimo-v2.5-pro", name: "MiMo-V2.5-Pro", pricing: { input: 0, output: 0 }, to: "mimo-v2.6-pro" },
  { type: "xiaomi-token-plan-sgp", from: "mimo-v2.5", name: "MiMo-V2.5", pricing: { input: 0, output: 0 }, to: "mimo-v2.6-flash" },
  { type: "xiaomi-token-plan-sgp", from: "mimo-v2.5-pro", name: "MiMo-V2.5-Pro", pricing: { input: 0, output: 0 }, to: "mimo-v2.6-pro" },
  // pi-ai 1.4.0 → 1.5.0. Retired without a successor: azure and openai gpt-realtime-2.1; google and
  // google-vertex gemini-3.1-flash-lite-image, and google gemini-3.1-flash-live-preview; huggingface
  // Qwen3-Next-80B-A3B-Thinking and MiMo-V2-Flash; mistral pixtral-large-latest (a moving alias);
  // nvidia z-ai/glm-5.3 (GLM-5.3-Flash is a different tier); opencode longcat-2.5-preview-free,
  // minimax-m3.1-flash-free and nemotron-3-ultra-free; opencode-go longcat-2.5-preview-free and
  // minimax-m3.1-flash-free (the paid M3.1 Flash is a different tier); and vercel-ai-gateway
  // arcee-ai/trinity-large-thinking, openai/gpt-3.5-turbo, gpt-4-turbo, gpt-4.1-nano-batch,
  // gpt-4.1-nano-fast and o4-mini-fast, poolside/laguna-s-2.1-free, and
  // spacexai/grok-4.1-fast-non-reasoning and grok-4.1-fast-reasoning.
  { type: "mistral", from: "mistral-large-2411", name: "Mistral Large 2.1", pricing: { input: 2, output: 6 }, to: "mistral-large-2512" },
  { type: "opencode", from: "deepseek-v4-flash", name: "DeepSeek V4 Flash", pricing: { input: 0.14, output: 0.28 }, to: "deepseek-v4.1-flash" },
  { type: "opencode-go", from: "gemini-4-argon-contributor", name: "Gemini 4 Argon Contributor", pricing: { input: 4, output: 20 }, to: "gemini-4-argon" },
  // pi-ai 1.5.0 → 1.5.2 (all in 1.5.1). Retired without a successor: fireworks gpt-oss-120b, inkling,
  // nemotron-3-ultra-nvfp4 and nemotron-lightning-3p5-30b-a3b; nvidia
  // meta/llama-3.2-11b-vision-instruct (the 90B is a different tier); and vercel-ai-gateway
  // google/gemini-3.5-flash-batch and gemini-3.7-flash-batch (no newer Flash has a batch id).
  { type: "vercel-ai-gateway", from: "meituan/longcat-2.5-preview", name: "LongCat 2.5 Preview", pricing: { input: 0.3, output: 1.2 }, to: "meituan/longcat-2.5" },
  { type: "vercel-ai-gateway", from: "xiaomi/mimo-v2.5", name: "MiMo M2.5", pricing: { input: 0.119, output: 0.238 }, to: "xiaomi/mimo-v2.6-flash" },
  { type: "vercel-ai-gateway", from: "xiaomi/mimo-v2.5-pro", name: "MiMo V2.5 Pro", pricing: { input: 0.3045, output: 0.609 }, to: "xiaomi/mimo-v2.6-pro" },
  // pi-ai 1.5.2 → 1.6.0. huggingface zai-org/GLM-4.5 is listed again, so its 1.5.0 alias is gone.
  // Retired without a successor: nvidia deepseek-ai/deepseek-v4.1-flash, google/diffusiongemma-26b-a4b-it,
  // meta/llama-3.2-90b-vision-instruct, mistralai/mistral-7b-instruct-v0.3, moonshotai/kimi-k2.6,
  // nvidia/llama-3.1-nemotron-70b-instruct, nvidia/llama-3.1-nemotron-ultra-253b-v1 and
  // openai/gpt-oss-20b (no model of those families is left there); opencode gemini-3.1-pro (no Pro is
  // left; Gemini 4 is a different line), glm-5.3-flash-free, inkling-2-small-free and
  // minimax-m3.1-flash-free; qwen-token-plan and qwen-token-plan-cn deepseek-v3.2; and
  // vercel-ai-gateway alibaba/qwen-3-235b, qwen3-coder and qwen3-next-80b-a3b-thinking,
  // bytedance/seed-1.6 and seed-1.8 (Seed 2.1 Turbo is a different tier), inception/mercury-coder-small,
  // minimax/minimax-m2.1-lightning, minimax-m2.5-highspeed and minimax-m2.7-highspeed (no speed tier
  // is left), nvidia/nemotron-3-nano-30b-a3b, poolside/laguna-s-2.1 and spacexai/grok-build-0.1.
  { type: "opencode", from: "gemini-3-flash", name: "Gemini 3 Flash", pricing: { input: 0.5, output: 3 }, to: "gemini-3.8-flash" },
  { type: "opencode", from: "glm-5", name: "GLM-5", pricing: { input: 1, output: 3.2 }, to: "glm-5.3" },
  { type: "opencode", from: "glm-5.1", name: "GLM-5.1", pricing: { input: 1.4, output: 4.4 }, to: "glm-5.3" },
  { type: "opencode", from: "glm-5.2", name: "GLM-5.2", pricing: { input: 1.4, output: 4.4 }, to: "glm-5.3" },
  { type: "opencode-go", from: "glm-5.2", name: "GLM-5.2", pricing: { input: 1.4, output: 4.4 }, to: "glm-5.3" },
  { type: "qwen-token-plan", from: "deepseek-v4-flash", name: "DeepSeek V4 Flash", pricing: { input: 0, output: 0 }, to: "deepseek-v4.1-flash" },
  { type: "qwen-token-plan-cn", from: "deepseek-v4-flash", name: "DeepSeek V4 Flash", pricing: { input: 0, output: 0 }, to: "deepseek-v4.1-flash" },
  { type: "vercel-ai-gateway", from: "inception/mercury-2", name: "Mercury 2", pricing: { input: 0.25, output: 0.75 }, to: "inception/mercury-3" },
  { type: "vercel-ai-gateway", from: "inception/mercury-2.5", name: "Mercury 2.5", pricing: { input: 0.04, output: 0.15 }, to: "inception/mercury-3" },
  { type: "vercel-ai-gateway", from: "minimax/minimax-m2", name: "MiniMax M2", pricing: { input: 0.3, output: 1.2 }, to: "minimax/minimax-m3" },
  // pi-ai 1.6.0 → 1.6.1. Their successors were removed too, so these earlier aliases are gone and their
  // ids retired: mistral devstral-medium-2507, devstral-small-2505, devstral-small-2507 and mistral-nemo,
  // and together MiniMaxAI/MiniMax-M2.7. Retired without a successor: azure and openai gpt-4,
  // gpt-4-turbo, gpt-4.1-nano, gpt-5-chat-latest, gpt-5.3-codex-spark, o1, o1-pro, o3-mini and o4-mini;
  // fireworks kimi-k3-spot; github-copilot gpt-5.6-terra (6.1 Terra is a new generation); google
  // gemini-2.5-computer-use-preview-10-2025; groq llama-3.1-8b-instant and llama-3.3-70b-versatile;
  // huggingface MiniMaxAI/MiniMax-M1-80k and Qwen/Qwen3-VL-235B-A22B-Thinking; mistral devstral-2512,
  // devstral-latest, devstral-medium-latest, labs-devstral-small-2512, labs-leanstral-1-5-1,
  // mistral-small-2506 (Small 4 is a new generation), open-mistral-nemo and pixtral-12b; nvidia
  // meta/muse-glimmer-30b; opencode kimi-k2.5 and kimi-k2.6 (K3 is a new generation) and
  // longcat-2.5-free; opencode-go longcat-2.5-free; together MiniMaxAI/MiniMax-M3 (M3.1 Flash is a
  // different tier) and thinkingmachines/Inkling; and vercel-ai-gateway alibaba/qwen3-max-thinking and
  // anthropic/claude-sonnet-4.5-batch.
  { type: "azure", from: "gpt-4o-2024-05-13", name: "GPT-4o (2024-05-13)", pricing: { input: 5, output: 15 }, to: "gpt-4o" },
  { type: "github-copilot", from: "claude-opus-5", name: "Claude Opus 5", pricing: { input: 5, output: 25 }, to: "claude-opus-5.5" },
  { type: "google", from: "gemini-3.1-flash-lite-preview", name: "Gemini 3.1 Flash Lite Preview", pricing: { input: 0.25, output: 1.5 }, to: "gemini-3.1-flash-lite" },
  { type: "groq", from: "qwen/qwen3.6-27b", name: "Qwen3.6 27B", pricing: { input: 0.6, output: 3 }, to: "qwen/qwen3.8-27b" },
  { type: "huggingface", from: "Qwen/Qwen3-235B-A22B", name: "Qwen3 235B-A22B", pricing: { input: 0.2, output: 0.8 }, to: "Qwen/Qwen3-235B-A22B-Instruct-2507" },
  { type: "mistral", from: "mistral-large-4-0-8", name: "Mistral Large 4.0.8", pricing: { input: 0.7, output: 2.1 }, to: "mistral-large-4" },
  { type: "mistral", from: "mistral-medium-2505", name: "Mistral Medium 3", pricing: { input: 0.4, output: 2 }, to: "mistral-medium-2604" },
  { type: "mistral", from: "mistral-medium-2508", name: "Mistral Medium 3.1", pricing: { input: 0.4, output: 2 }, to: "mistral-medium-2604" },
  { type: "mistral", from: "mistral-medium-3.5", name: "Mistral Medium 3.5", pricing: { input: 1.5, output: 7.5 }, to: "mistral-medium-2604" },
  { type: "openai", from: "gpt-4o-2024-05-13", name: "GPT-4o (2024-05-13)", pricing: { input: 5, output: 15 }, to: "gpt-4o" },
  { type: "opencode-go", from: "longcat-2.0", name: "LongCat-2.0", pricing: { input: 0.3, output: 1.2 }, to: "longcat-2.5" },
  { type: "opencode-go", from: "mimo-v2.5", name: "MiMo V2.5", pricing: { input: 0.14, output: 0.28 }, to: "mimo-v2.6-flash" },
  { type: "opencode-go", from: "mimo-v2.5-pro", name: "MiMo V2.5 Pro", pricing: { input: 0.435, output: 0.87 }, to: "mimo-v2.6-pro" },
  // pi-ai 1.6.1 → 1.7.0. Together dropped DeepSeek V4 Pro 0813, so the 1.1.0 alias to it is gone and
  // deepseek-ai/DeepSeek-V4-Pro is retired with it. Retired without a successor: amazon-bedrock
  // Claude Sonnet 4 (apac, eu, global and us; Sonnet 4.5 is a new generation), eu.anthropic.claude-fable-5
  // and jp.anthropic.claude-sonnet-5 (no newer Fable or Sonnet is left in those regions) and
  // us.amazon.nova-premier-v1:0; ant-ling Ling-2.6-1T, Ling-2.6-flash and Ring-2.6-1T (Ling 3 is a new
  // generation); cloudflare-ai-gateway and cloudflare-workers-ai deepseek-v4-pro-0813, kimi-k2.6,
  // kimi-k2.7-code, nemotron-3-120b-a12b, qwen3-30b-a3b-fp8 and glm-5.3-flash (GLM-5.3 is a different
  // tier); and together openai/gpt-oss-120b.
  { type: "amazon-bedrock", from: "jp.anthropic.claude-opus-5", name: "Claude Opus 5 (JP)", pricing: { input: 5.5, output: 27.5 }, to: "jp.anthropic.claude-opus-5-5" },
  { type: "cloudflare-ai-gateway", from: "workers-ai/@cf/deepseek-ai/deepseek-v4-flash-0731", name: "DeepSeek V4 Flash 0731", pricing: { input: 0.44, output: 1.32 }, to: "workers-ai/@cf/deepseek-ai/deepseek-v4.1-flash-1017" },
  { type: "cloudflare-ai-gateway", from: "workers-ai/@cf/zai-org/glm-5.2", name: "Glm 5.2", pricing: { input: 1.4, output: 4.4 }, to: "workers-ai/@cf/zai-org/glm-5.3" },
  { type: "cloudflare-workers-ai", from: "@cf/deepseek-ai/deepseek-v4-flash-0731", name: "DeepSeek V4 Flash 0731", pricing: { input: 0.44, output: 1.32 }, to: "@cf/deepseek-ai/deepseek-v4.1-flash-1017" },
  { type: "cloudflare-workers-ai", from: "@cf/zai-org/glm-5.2", name: "Glm 5.2", pricing: { input: 1.4, output: 4.4 }, to: "@cf/zai-org/glm-5.3" },
  { type: "qwen-token-plan", from: "qwen4-max-preview", name: "Qwen4 Max Preview", pricing: { input: 0, output: 0 }, to: "qwen4-max" },
  { type: "qwen-token-plan-cn", from: "qwen4-max-preview", name: "Qwen4 Max Preview", pricing: { input: 0, output: 0 }, to: "qwen4-max" },
  { type: "qwen-token-plan-individual", from: "qwen4-max-preview", name: "Qwen4 Max Preview", pricing: { input: 0, output: 0 }, to: "qwen4-max" },
  // pi-ai 1.7.0 → 1.8.0. Retired without a successor: anthropic claude-sonnet-4-5 and
  // claude-sonnet-4-5-20250929 (Sonnet 4.6 is a new generation); baseten
  // deepseek-ai/DeepSeek-V4-Flash-0731, DeepSeek-V4.1-Flash and DeepSeek-V4.1-Flash-Fast,
  // nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B, openai/gpt-oss-120b and zai-org/GLM-5.2-Fast (GLM 5.4
  // is a new generation and has no fast tier); google-vertex gemini-2.5-flash, gemini-2.5-flash-lite
  // and gemini-2.5-pro; the 28 huggingface ids the upgrade removed (no same-family, same-tier id took
  // their place; `scripts/pi-catalog-diff.mjs 1.7.0` lists them); mistral glm-5-2 and zai-glm-5-2;
  // nvidia google/gemma-3-12b-it, google/gemma-3-4b-it and nvidia/cosmos-reason2-8b; opencode
  // beam-free (no Beam is left there); opencode and opencode-go kimi-k2.7-code (K3 is a new
  // generation); opencode-go hungerg-free and hy4-flash-free (hy4-flash is the paid tier); together
  // Prism-ML/Ternary-Bonsai-27B; vercel-ai-gateway google/gemini-2.5-flash-batch and
  // gemini-2.5-pro-batch; and zai-coding-cn glm-4.6v and glm-5.3-highspeed.
  { type: "opencode-go", from: "beam-free", name: "Beam Free", pricing: { input: 0, output: 0 }, to: "beam-contributor" },
  { type: "opencode-go", from: "step-5-preview", name: "Step 5 Preview", pricing: { input: 1, output: 2.7 }, to: "step-5" },
  { type: "vercel-ai-gateway", from: "recursive/flint-v1.0", name: "Flint", pricing: { input: 0, output: 0 }, to: "recursive/flint-v1.1" },
  { type: "vercel-ai-gateway", from: "reflection/beam-free", name: "Beam 1.0 (Free)", pricing: { input: 0, output: 0 }, to: "reflection/beam-contributor" },
  // pi-ai 1.8.0 → 1.9.0. Retired without a successor: opencode claude-sonnet-4-5 (Sonnet 4.6 is a
  // new generation); opencode-go hy3 (Hy4 is a new generation); qwen-token-plan and
  // qwen-token-plan-cn MiniMax-M2.5 (no MiniMax is left there); and together
  // reflection/Beam-1.0-501B-A23B (no Beam is left there).
  { type: "opencode-go", from: "hy4-preview", name: "Hy4 preview", pricing: { input: 0.834, output: 2.501 }, to: "hy4" },
  { type: "qwen-token-plan", from: "glm-5", name: "GLM-5", pricing: { input: 0, output: 0 }, to: "glm-5.3" },
  { type: "qwen-token-plan", from: "kimi-k2.5", name: "Kimi K2.5", pricing: { input: 0, output: 0 }, to: "kimi-k2.6" },
  { type: "qwen-token-plan-cn", from: "glm-5", name: "GLM-5", pricing: { input: 0, output: 0 }, to: "glm-5.3" },
  { type: "qwen-token-plan-cn", from: "kimi-k2.5", name: "Kimi K2.5", pricing: { input: 0, output: 0 }, to: "kimi-k2.6" },
  // pi-ai 1.9.0 → 1.9.1. github-copilot dropped Gemini 3.8 Flash, so the 1.4.0 aliases to it are gone
  // and gemini-3.5-flash, gemini-3.6-flash and gemini-3.7-flash are retired with it (Gemini 4 is a
  // different line). Retired without a successor: github-copilot gemini-4-argon (Carbon is a new
  // generation) and kimi-k3 (no Kimi is left there); huggingface deepseek-ai/DeepSeek-R1-0528 and
  // DeepSeek-V3-0324, google/gemma-3-4b-it, meta-llama/Llama-3.2-3B-Instruct and
  // Llama-4-Scout-17B-16E-Instruct, and Qwen/Qwen2.5-Coder-32B-Instruct and Qwen2.5-VL-72B-Instruct;
  // and opencode flint-40b-free and tinsel-alpha-free.
  { type: "github-copilot", from: "claude-fable-5", name: "Claude Fable 5", pricing: { input: 10, output: 50 }, to: "claude-fable-5.1" },
  { type: "github-copilot", from: "grok-4.6", name: "Grok 4.6", pricing: { input: 2, output: 6 }, to: "grok-4.7" },
  // pi-ai 1.9.1 → 1.10.0. Retired without a successor: vercel-ai-gateway openai/gpt-5-batch,
  // gpt-5-fast, gpt-5-mini-batch, gpt-5-mini-fast and gpt-5-nano-batch (the standard ids are a
  // different service tier), openai/gpt-5-pro and gpt-5-pro-batch (GPT-5.2 pro is a new generation)
  // and openai/o3, o3-fast and o3-pro (no o3 is left there beyond o3-mini, a different tier).
  // pi-ai 1.10.0 → 1.11.0. github-copilot dropped MAI-Code-1.1-Flash, so the 1.4.0 alias to it is gone
  // and mai-code-1-flash-picker is retired with it (MAI-Code 2 is a new generation);
  // cloudflare-ai-gateway dropped claude-sonnet-4-5, so the 1.1.0 alias to it is gone and
  // claude-sonnet-4.5 is retired with it. Retired without a
  // successor: azure and openai gpt-5, gpt-5-mini, gpt-5-nano and gpt-5-pro (GPT-5.1 and later are new
  // generations), o3 and o3-pro; cloudflare-ai-gateway claude-sonnet-4-5 (Sonnet 4.6 is a new
  // generation), gpt-4.1-nano, gpt-5, gpt-5-mini, gpt-5-nano, o3, o3-mini and o4-mini; huggingface
  // inclusionAI/Ling-3.0-flash and Ling-3.0-flash-VL and Qwen/Qwen3.8-Flash-Next; meta and
  // vercel-ai-gateway muse-spark-1.2-contributor and muse-spark-1.3-contributor (the standard Muse
  // Spark ids cost twelve times as much, a different tier); nvidia mistralai/mistral-large-4-1t-a52b
  // (no Mistral is left there); opencode seaglass-alpha-free and tidepool-alpha-free; opencode-go
  // muse-ember-1.1-free (the paid Muse Ember 1.1 is a different tier), muse-spark-1.2-contributor and
  // muse-spark-1.3-contributor (no Muse Spark is left there); together Qwen/Qwen3.6-Plus, Qwen3.7-Max,
  // Qwen3.7-Plus, Qwen3.8-Flash and Qwen4-Max (only Qwen3.5 9B is left there); vercel-ai-gateway
  // moonshotai/kimi-k2 (K2.5 is a new generation), openai/o1 and o4-mini, and thinkingmachines/inkling
  // (Inkling 2 is a new generation); and zai glm-4.7, glm-5-turbo, glm-5.2-highspeed and
  // glm-5.3-highspeed (no Turbo or Highspeed tier is left there).
  { type: "vercel-ai-gateway", from: "minimax/minimax-m2.7", name: "MiniMax M2.7", pricing: { input: 0.3, output: 1.2 }, to: "minimax/minimax-m3" },
  { type: "zai", from: "glm-5.2", name: "GLM-5.2", pricing: { input: 1.4, output: 4.4 }, to: "glm-5.3" },
  // pi-ai 1.11.0 → 1.12.0. amazon-bedrock dropped twelve ids without a region prefix; each is the same
  // model at the same price under its US inference profile, so it moves there. Retired without a
  // successor: huggingface nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16 (no Nano is left there) and
  // thinkingmachines/Inkling-Small (Inkling 2 is a new generation); opencode and opencode-go
  // subq-savant-1.4-free (the paid SubQ Savant 1.4 is a different tier); and vercel-ai-gateway
  // moonshotai/kimi-k2.7-code and kimi-k2.7-code-highspeed (K3 is a new generation).
  { type: "amazon-bedrock", from: "amazon.nova-2-lite-v1:0", name: "Nova 2 Lite", pricing: { input: 0.33, output: 2.75 }, to: "us.amazon.nova-2-lite-v1:0" },
  { type: "amazon-bedrock", from: "anthropic.claude-fable-5-1", name: "Claude Fable 5.1", pricing: { input: 11, output: 55 }, to: "us.anthropic.claude-fable-5-1" },
  { type: "amazon-bedrock", from: "anthropic.claude-fable-5-2", name: "Claude Fable 5.2", pricing: { input: 8.8, output: 44 }, to: "us.anthropic.claude-fable-5-2" },
  { type: "amazon-bedrock", from: "anthropic.claude-haiku-4-5-20251001-v1:0", name: "Claude Haiku 4.5", pricing: { input: 1.1, output: 5.5 }, to: "us.anthropic.claude-haiku-4-5-20251001-v1:0" },
  { type: "amazon-bedrock", from: "anthropic.claude-opus-4-1-20250805-v1:0", name: "Claude Opus 4.1", pricing: { input: 15, output: 75 }, to: "us.anthropic.claude-opus-4-1-20250805-v1:0" },
  { type: "amazon-bedrock", from: "anthropic.claude-opus-4-5-20251101-v1:0", name: "Claude Opus 4.5", pricing: { input: 5.5, output: 27.5 }, to: "us.anthropic.claude-opus-4-5-20251101-v1:0" },
  { type: "amazon-bedrock", from: "anthropic.claude-sonnet-4-5-20250929-v1:0", name: "Claude Sonnet 4.5", pricing: { input: 3.3, output: 16.5 }, to: "us.anthropic.claude-sonnet-4-5-20250929-v1:0" },
  { type: "amazon-bedrock", from: "meta.llama4-maverick-17b-instruct-v1:0", name: "Llama 4 Maverick 17B Instruct", pricing: { input: 0.24, output: 0.97 }, to: "us.meta.llama4-maverick-17b-instruct-v1:0" },
  { type: "amazon-bedrock", from: "meta.llama4-scout-17b-instruct-v1:0", name: "Llama 4 Scout 17B Instruct", pricing: { input: 0.17, output: 0.66 }, to: "us.meta.llama4-scout-17b-instruct-v1:0" },
  { type: "amazon-bedrock", from: "mistral.pixtral-large-2502-v1:0", name: "Pixtral Large (25.02)", pricing: { input: 2, output: 6 }, to: "us.mistral.pixtral-large-2502-v1:0" },
  { type: "amazon-bedrock", from: "writer.palmyra-x4-v1:0", name: "Palmyra X4", pricing: { input: 2.5, output: 10 }, to: "us.writer.palmyra-x4-v1:0" },
  { type: "amazon-bedrock", from: "writer.palmyra-x5-v1:0", name: "Palmyra X5", pricing: { input: 0.6, output: 6 }, to: "us.writer.palmyra-x5-v1:0" },
];

export function modelAlias(type: LlmProviderType, id: string): ModelAlias | undefined {
  return modelAliases.find((alias) => alias.type === type && alias.from === id);
}
