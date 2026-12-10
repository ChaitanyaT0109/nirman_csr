import "server-only";
import { z } from "zod";
import { plainText } from "@/lib/format";

/**
 * Optional AI helpers on any OpenAI-compatible chat API (Groq, Gemini's OpenAI endpoint,
 * OpenRouter…). Configure three server-only settings in .env.local (and in Vercel):
 *
 *   AI_BASE_URL=https://api.groq.com/openai/v1
 *   AI_API_KEY=<your key>
 *   AI_MODEL=<a model id from your provider's console>
 *
 * Without them every AI button stays hidden. A person always reviews what the AI suggests
 * before anything is saved or sent, and only approved project facts are ever sent to it:
 * never names, emails or phone numbers.
 */
export function aiEnabled() {
  return Boolean(process.env.AI_BASE_URL && process.env.AI_API_KEY && process.env.AI_MODEL);
}

/** Longest text a person can type into an AI box. */
export const AI_INPUT_MAX = 500;

// Per-person daily cap (per server instance; the provider's own rate limit is the hard stop).
const DAILY_LIMIT = Math.max(1, Number(process.env.AI_DAILY_LIMIT) || 60);
const usage = new Map<string, number>();
function takeQuota(userId: string) {
  const key = `${userId}|${new Date().toISOString().slice(0, 10)}`;
  const used = usage.get(key) ?? 0;
  if (used >= DAILY_LIMIT) return false;
  usage.set(key, used + 1);
  if (usage.size > 5000) usage.clear();
  return true;
}

/** Looks like an Aadhaar-style ID or an Indian mobile number: such text never goes to the AI or back into the app. */
export const PERSONAL_NUMBER = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b|\b[6-9]\d{9}\b|[\w.+-]+@[\w-]+\.[\w.]+/;

export type AiResult<T> = { ok: true; data: T } | { ok: false; message: string };

/**
 * Asks the model for a JSON object and checks it against `schema`. Anything that doesn't
 * match is rejected, so callers only ever see well-formed, validated values.
 */
export async function aiJson<T>(opts: { userId: string; system: string; user: string; schema: z.ZodType<T>; maxTokens?: number }): Promise<AiResult<T>> {
  if (!aiEnabled()) return { ok: false, message: "AI isn't set up on this server." };
  if (!takeQuota(opts.userId)) return { ok: false, message: "You've reached today's AI limit. Try again tomorrow." };

  // Reasoning models spend part of max_tokens thinking, so keep plenty of room. If a provider or
  // model rejects JSON mode (HTTP 400), ask once more without it: the reply is still parsed and checked.
  const call = (jsonMode: boolean) =>
    fetch(`${process.env.AI_BASE_URL!.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.AI_API_KEY}` },
      body: JSON.stringify({
        model: process.env.AI_MODEL,
        temperature: 0.2,
        max_tokens: Math.max(opts.maxTokens ?? 0, 1500),
        ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: `${opts.system}\nReply with one JSON object only.` },
          { role: "user", content: opts.user },
        ],
      }),
      signal: AbortSignal.timeout(25_000),
      cache: "no-store",
    });

  let res: Response;
  try {
    res = await call(true);
    if (res.status === 400) res = await call(false);
  } catch {
    return { ok: false, message: "The AI service didn't answer. Try again in a moment." };
  }
  if (res.status === 429) return { ok: false, message: "The AI service is busy (rate limit). Try again in a minute." };
  if (res.status === 401 || res.status === 403) return { ok: false, message: "The AI key was refused. Check AI_API_KEY." };
  if (res.status === 404) return { ok: false, message: "The AI model or address wasn't found. Check AI_BASE_URL and AI_MODEL." };
  if (!res.ok) return { ok: false, message: `The AI service returned an error (${res.status}).` };

  let content = "";
  try {
    const body = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
    content = body.choices?.[0]?.message?.content ?? "";
  } catch {
    return { ok: false, message: "The AI reply couldn't be read." };
  }
  // Drop any visible reasoning and code fences, then take the outermost {...}.
  const cleaned = content.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const from = cleaned.indexOf("{");
  const to = cleaned.lastIndexOf("}");
  let parsed: unknown;
  try {
    if (from < 0 || to <= from) throw new Error("no object");
    parsed = JSON.parse(cleaned.slice(from, to + 1));
  } catch {
    return { ok: false, message: "The AI reply wasn't in the expected format. Try again." };
  }
  const checked = opts.schema.safeParse(plainStrings(parsed));
  if (!checked.success) return { ok: false, message: "The AI reply didn't fit this form. Try rewording." };
  return { ok: true, data: checked.data };
}

/** Numbers in a text (ignoring Indian digit grouping), for checking AI drafts against the source facts. */
export function numbersIn(text: string): string[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, "").replace(/\.0+$/, "")).filter((n) => n.length > 0);
}

/** Models like long dashes and arrows; the app writes plain hyphens and "to". Applied to every string in a reply. */
function plainStrings(v: unknown): unknown {
  if (typeof v === "string") return plainText(v);
  if (Array.isArray(v)) return v.map(plainStrings);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plainStrings(x)]));
  return v;
}
