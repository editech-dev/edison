// Input limits for the public API routes (pure: no Next or Redis imports, so they are easy to test).

export const CHAT_LIMITS = {
  maxMessages: 30,
  maxUserChars: 2_000,
  maxAssistantChars: 12_000,
  maxTotalChars: 60_000,
  maxBodyBytes: 128 * 1024,
} as const;

export const LOG_CHAT_LIMITS = {
  ...CHAT_LIMITS,
  maxMessages: 60,
  maxTotalChars: 120_000,
  maxBodyBytes: 256 * 1024,
} as const;

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type Validation<T> = { ok: true; value: T } | { ok: false; status: 400 | 413; error: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// GitHub repository names: letters, digits, '.', '-' and '_' (up to 100 characters).
const REPO_SLUG_RE = /^[A-Za-z0-9._-]{1,100}$/;

export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_RE.test(value);
export const isRepoSlug = (value: unknown): value is string =>
  typeof value === 'string' && REPO_SLUG_RE.test(value) && value !== '.' && value !== '..';

type ChatLimits = { maxMessages: number; maxUserChars: number; maxAssistantChars: number; maxTotalChars: number };

export function validateChatMessages(input: unknown, limits: ChatLimits = CHAT_LIMITS): Validation<ChatMessage[]> {
  if (!Array.isArray(input) || input.length === 0) return { ok: false, status: 400, error: 'Invalid messages format' };
  if (input.length > limits.maxMessages) return { ok: false, status: 413, error: 'Too many messages' };
  let total = 0;
  const messages: ChatMessage[] = [];
  for (const item of input) {
    const { role, content } = (item ?? {}) as { role?: unknown; content?: unknown };
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string' || content.trim() === '') {
      return { ok: false, status: 400, error: 'Invalid messages format' };
    }
    const max = role === 'user' ? limits.maxUserChars : limits.maxAssistantChars;
    if (content.length > max) return { ok: false, status: 413, error: 'Message too long' };
    total += content.length;
    messages.push({ role, content });
  }
  if (total > limits.maxTotalChars) return { ok: false, status: 413, error: 'Conversation too long' };
  return { ok: true, value: messages };
}

/** Reads a JSON body, rejecting it before parsing when it exceeds `maxBytes`. */
export async function readJsonBody(req: Request, maxBytes: number): Promise<Validation<unknown>> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, status: 413, error: 'Request body too large' };
  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON body' };
  }
  if (new TextEncoder().encode(text).length > maxBytes) return { ok: false, status: 413, error: 'Request body too large' };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON body' };
  }
}
