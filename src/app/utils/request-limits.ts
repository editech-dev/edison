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

type FitLimits = ChatLimits & { maxBodyBytes: number };
const TRUNCATED = '…';
// Room for the rest of the JSON body (`chatId`, keys and quotes).
const BODY_MARGIN_BYTES = 1024;

/**
 * Client side of the limits: the latest turns that the API accepts. Over-long messages are shortened, the oldest
 * turns are dropped until the count, the characters and the encoded size fit, and the result opens with a user
 * turn. Without it a long answer or a long session would make every later request fail with 413.
 */
export function fitMessagesToLimits(all: readonly ChatMessage[], limits: FitLimits = CHAT_LIMITS): ChatMessage[] {
  const shorten = ({ role, content }: ChatMessage): ChatMessage => {
    const max = role === 'user' ? limits.maxUserChars : limits.maxAssistantChars;
    return { role, content: content.length > max ? content.slice(0, max - TRUNCATED.length) + TRUNCATED : content };
  };
  const recent = all.filter((m) => m.content.trim() !== '').slice(-limits.maxMessages).map(shorten);
  const size = () => new TextEncoder().encode(JSON.stringify(recent)).length;
  let chars = recent.reduce((sum, m) => sum + m.content.length, 0);
  while (recent.length > 0 && (chars > limits.maxTotalChars || recent[0].role !== 'user' || size() > limits.maxBodyBytes - BODY_MARGIN_BYTES)) {
    chars -= recent.shift()!.content.length;
  }
  return recent;
}

/**
 * Reads a JSON body, rejecting it before parsing when it exceeds `maxBytes`. The body is read as a stream and
 * cancelled as soon as it passes the limit, so a chunked upload without `Content-Length` is never fully buffered.
 */
export async function readJsonBody(req: Request, maxBytes: number): Promise<Validation<unknown>> {
  const tooLarge = { ok: false, status: 413, error: 'Request body too large' } as const;
  const invalid = { ok: false, status: 400, error: 'Invalid JSON body' } as const;
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge;

  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    const reader = req.body?.getReader();
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) {
        await reader.cancel().catch(() => {});
        return tooLarge;
      }
      chunks.push(value);
    }
  } catch {
    return invalid;
  }

  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return invalid;
  }
}
