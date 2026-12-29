// The only file that talks to Anthropic.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

export const MODEL = "claude-opus-5-6";
export type Effort = "low" | "medium" | "high";
export type Ask = { system: string; user: string; history?: { role: "user" | "assistant"; content: string }[]; effort: Effort; maxTokens?: number; search?: number; signal?: AbortSignal };

/** What the features need from a model. Tests use a fake one. */
export interface Model {
  readonly spent: number;
  text(ask: Ask, onText?: (piece: string) => void): Promise<string>;
  json<T>(ask: Ask, schema: z.ZodType<T>): Promise<T>;
}

export type Trouble = "key" | "credit" | "refused" | "cut" | "busy" | "network" | "budget" | "other";
export const MESSAGES: Record<Trouble, string> = {
  key: "The AI features need an Anthropic API key. Put it after ANTHROPIC_API_KEY= in the .env file, then restart the app.",
  credit: "Your Anthropic account has no API credit left. Add some under Billing in the Claude Console.",
  refused: "Claude declined this request. Try asking in another way.",
  cut: "The answer was cut before its end. Try again.",
  busy: "Claude is very busy. Wait a minute, then try again.",
  network: "The connection to Claude was lost. Check your internet access, then try again.",
  budget: "The spending cap for this session is reached. Raise MAX_SPEND_USD in .env and restart to go on.",
  other: "Claude's answer could not be used. Try again.",
};
export class ModelError extends Error {
  trouble: Trouble;
  constructor(trouble: Trouble, cause?: unknown) { super(MESSAGES[trouble], { cause }); this.trouble = trouble; }
}

// Dollars per million tokens: input, output, cache read, cache write.
const PRICE: Record<string, number[]> = { "claude-opus-5-6": [4, 20, 0.2, 5], "claude-opus-5-5": [4, 20, 0.2, 5] };
const OTHER = [5, 25, 0.5, 6.25], PER_SEARCH = 0.01;
type Usage = { model?: string | null; input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
export function costOf(usage: Usage & { iterations?: unknown[] | null; server_tool_use?: { web_search_requests?: number } | null }, model = MODEL) {
  const parts = usage.iterations?.length ? (usage.iterations as Usage[]) : [usage];
  return parts.reduce((sum, u) => {
    const [i, o, r, w] = PRICE[u.model ?? model] ?? OTHER;
    return sum + ((u.input_tokens ?? 0) * i + (u.output_tokens ?? 0) * o + (u.cache_read_input_tokens ?? 0) * r + (u.cache_creation_input_tokens ?? 0) * w) / 1e6;
  }, (usage.server_tool_use?.web_search_requests ?? 0) * PER_SEARCH);
}

function translate(e: unknown): Error {
  if (e instanceof ModelError || e instanceof Anthropic.APIUserAbortError) return e;
  if (e instanceof Anthropic.APIConnectionError) return new ModelError("network", e);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new ModelError("key", e);
  if (e instanceof Anthropic.RateLimitError) return new ModelError("busy", e);
  if (e instanceof Anthropic.APIError) {
    if (e.status === 402 || /credit balance|billing_error/i.test(e.message)) return new ModelError("credit", e);
    return new ModelError(e.status === 529 || e.status === 503 ? "busy" : "other", e);
  }
  return new ModelError("network", e);
}

export class Claude implements Model {
  spent = 0;
  private client: Anthropic | undefined;
  private key: string | undefined;
  private cap: number;
  constructor(key: string | undefined, cap: number, client?: Anthropic) { this.key = key; this.cap = cap; this.client = client; }

  private async run(ask: Ask, format: object | undefined, onText?: (piece: string) => void): Promise<string> {
    if (!this.key) throw new ModelError("key");
    this.client ??= new Anthropic({ apiKey: this.key });
    const messages: Anthropic.Beta.BetaMessageParam[] = [...(ask.history ?? []), { role: "user", content: ask.user }];
    let text = "";
    for (let turn = 0; turn < 6; turn++) {
      if (this.spent >= this.cap) throw new ModelError("budget");
      let seen: Usage | undefined, received = 0, message: Anthropic.Beta.BetaMessage;
      try {
        const stream = this.client.beta.messages.stream({
          model: MODEL, max_tokens: ask.maxTokens ?? 16_000,
          // If a safety check declines the request, the API retries it on another Claude model.
          betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
          output_config: { effort: ask.effort, ...(format ? { format: format as never } : {}) },
          system: [{ type: "text", text: ask.system, cache_control: { type: "ephemeral" } }],
          ...(ask.search ? { tools: [{ type: "web_search_20260318" as const, name: "web_search" as const, max_uses: ask.search }] } : {}),
          messages,
        }, { signal: ask.signal });
        for await (const event of stream) {
          if (event.type === "message_start") seen = event.message.usage;
          else if (event.type === "content_block_delta" && event.delta.type === "text_delta") { received += event.delta.text.length; onText?.(event.delta.text); }
        }
        message = await stream.finalMessage();
      } catch (e) {
        // An interrupted answer never reports its real usage: count what arrived, plus some thinking.
        if (seen) this.spent += costOf({ ...seen, output_tokens: received / 3 + 1500 });
        throw translate(e);
      }
      this.spent += costOf(message.usage as Usage, message.model);
      text += message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      if (message.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: message.content }); continue; }
      if (message.stop_reason === "refusal") throw new ModelError("refused");
      if (message.stop_reason === "max_tokens") throw new ModelError("cut");
      if (message.stop_reason !== "end_turn") throw new ModelError("other");
      return text;
    }
    throw new ModelError("cut");
  }

  text(ask: Ask, onText?: (piece: string) => void) { return this.run(ask, undefined, onText); }

  async json<T>(ask: Ask, schema: z.ZodType<T>): Promise<T> {
    const format = { type: "json_schema", schema: zodOutputFormat(schema).schema };
    let note = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const raw = await this.run({ ...ask, user: ask.user + note }, format);
      let value: unknown;
      try { value = JSON.parse(raw); } catch { continue; }
      const parsed = schema.safeParse(value);
      if (parsed.success) return parsed.data;
      note = `\n\nA first answer broke these limits. Respect them exactly:\n${parsed.error.issues.slice(0, 8).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n")}`;
    }
    throw new ModelError("other");
  }
}
