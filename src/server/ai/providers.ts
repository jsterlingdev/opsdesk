import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";
import { env, type AiProviderName } from "@/server/env";

export interface StructuredRequest<S extends z.ZodType> {
  name: string;
  system: string;
  user: string;
  schema: S;
  maxTokens: number;
  effort: "low" | "medium" | "high";
}

export interface RemoteProvider {
  readonly name: Exclude<AiProviderName, "demo">;
  readonly model: string;
  generate<S extends z.ZodType>(req: StructuredRequest<S>, signal: AbortSignal): Promise<z.infer<S>>;
}

export class ProviderError extends Error {}

class AnthropicProvider implements RemoteProvider {
  readonly name = "anthropic" as const;
  readonly model = env.anthropicModel;
  private readonly client = new Anthropic({ maxRetries: 1 });

  async generate<S extends z.ZodType>(req: StructuredRequest<S>, signal: AbortSignal): Promise<z.infer<S>> {
    const response = await this.client.beta.messages.parse(
      {
        model: this.model,
        max_tokens: req.maxTokens,
        system: req.system,
        messages: [{ role: "user", content: req.user }],
        output_config: { effort: req.effort, format: betaZodOutputFormat(req.schema) },
        // Server-side fallback: if the model declines on policy grounds, the API retries on its default fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      },
      { signal },
    );
    if (response.stop_reason === "refusal") throw new ProviderError("The model declined this request.");
    if (response.stop_reason === "max_tokens") throw new ProviderError("The model response was truncated.");
    if (response.parsed_output === null || response.parsed_output === undefined) throw new ProviderError("The model returned output that did not match the schema.");
    return response.parsed_output as z.infer<S>;
  }
}

class OpenAIProvider implements RemoteProvider {
  readonly name = "openai" as const;
  readonly model = env.openaiModel;
  private readonly client = new OpenAI({ maxRetries: 1 });

  async generate<S extends z.ZodType>(req: StructuredRequest<S>, signal: AbortSignal): Promise<z.infer<S>> {
    const response = await this.client.responses.parse(
      {
        model: this.model,
        instructions: req.system,
        input: req.user,
        max_output_tokens: req.maxTokens,
        text: { format: zodTextFormat(req.schema as never, req.name) },
      },
      { signal },
    );
    if (response.output_parsed === null || response.output_parsed === undefined) throw new ProviderError("The model returned output that did not match the schema.");
    return response.output_parsed as z.infer<S>;
  }
}

let cached: { key: string; provider: RemoteProvider | null } | null = null;

export function getRemoteProvider(): RemoteProvider | null {
  const name = env.aiProvider;
  const key = `${name}:${name === "anthropic" ? env.anthropicModel : env.openaiModel}`;
  if (cached?.key === key) return cached.provider;
  const provider = name === "anthropic" ? new AnthropicProvider() : name === "openai" ? new OpenAIProvider() : null;
  cached = { key, provider };
  return provider;
}
