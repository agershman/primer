import { LLM_REQUEST_TIMEOUT_MS } from "../../config/constants.js";
import type { Env } from "../../types.js";
import { WorkersAiError, workersInference } from "../workers-ai.js";
import { parseClaudeJson } from "./anthropic-adapter.js";
import type {
  CreateMessageOptions,
  GenerateJsonOptions,
  GenerateJsonResult,
  LLMClient,
  NormalizedMessageResponse,
  StreamEvent,
} from "./types.js";

// Native binding. Only visible on installations that explicitly enable text inference.
export class WorkersAdapter implements LLMClient {
  constructor(private ai: Env["AI"]) {}
  async createMessage(opts: CreateMessageOptions): Promise<NormalizedMessageResponse> {
    return this.complete(opts, "text");
  }
  private async complete(
    opts: CreateMessageOptions,
    format: "text" | "json",
    responseSchema?: Record<string, unknown>,
  ): Promise<NormalizedMessageResponse> {
    if (opts.serverTools?.length) throw new Error("Hosted tools unavailable for this model");
    const messages = opts.messages.map((m) => ({
      role: m.role,
      content:
        typeof m.content === "string"
          ? m.content
          : m.content.map((b) => (b.type === "text" ? b.text : b.type === "tool_result" ? b.content : "")).join("\n"),
    }));
    const input = {
      messages: [...(opts.system ? [{ role: "system", content: opts.system }] : []), ...messages],
      max_tokens: Math.min(opts.maxTokens ?? opts.spec.maxTokens ?? 1800, 4096),
      temperature: opts.spec.temperature ?? 0.2,
      // A prompt alone can yield unescaped newlines or missing commas in lesson text.
      ...(responseSchema
        ? { response_format: { type: "json_schema", json_schema: responseSchema } }
        : format === "json"
          ? { response_format: { type: "json_object" } }
          : {}),
    };
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const call = workersInference(
        () => this.ai.run(opts.spec.model as keyof AiModels, input as never) as Promise<unknown>,
      );
      const raw = (await Promise.race([
        call,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new WorkersAiError("temporary")), LLM_REQUEST_TIMEOUT_MS);
        }),
      ])) as {
        response?: string | Record<string, unknown>;
        choices?: { message: { content: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      // Cloudflare sometimes decodes JSON into response even for plain
      // chat requests. Normalize it before the shared JSON parser runs.
      const content = raw?.response ?? raw?.choices?.[0]?.message?.content;
      const text = typeof content === "object" && content !== null ? JSON.stringify(content) : content;
      if (!text || typeof text !== "string") throw new Error("No text from Workers AI");
      return {
        id: crypto.randomUUID(),
        model: opts.spec.model,
        content: [{ type: "text", text }],
        stopReason: "end_turn",
        usage: {
          ...(raw.usage?.prompt_tokens == null || raw.usage?.completion_tokens == null ? { estimated: true } : {}),
          inputTokens: raw.usage?.prompt_tokens ?? Math.ceil(JSON.stringify(input).length / 4),
          outputTokens: raw.usage?.completion_tokens ?? Math.ceil(text.length / 4),
        },
      };
    } finally {
      clearTimeout(timeout);
    }
  }
  async *streamMessage(opts: CreateMessageOptions): AsyncGenerator<StreamEvent> {
    const answer = await this.createMessage(opts);
    yield { type: "message_start", usage: { ...answer.usage, outputTokens: 0 } };
    for (const part of answer.content) if (part.type === "text") yield { type: "text_delta", text: part.text };
    yield {
      type: "message_delta",
      stopReason: "end_turn",
      usage: { inputTokens: 0, outputTokens: answer.usage.outputTokens },
    };
    yield { type: "done" };
  }
  async generateJson<T>(opts: GenerateJsonOptions): Promise<GenerateJsonResult<T>> {
    const { content, usage } = await this.complete(
      {
        ...opts,
        system: opts.system + "\nReply with a single valid JSON object only. No Markdown.",
        messages: [{ role: "user", content: opts.user }],
      },
      "json",
      opts.responseSchema,
    );
    const first = content[0];
    if (first?.type !== "text") throw new Error("Expected JSON");
    return { result: parseClaudeJson<T>(first.text), usage };
  }
}
