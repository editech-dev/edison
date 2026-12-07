import { NextResponse } from 'next/server';
import { saveChat } from '@/app/utils/redis';
import { LOG_CHAT_LIMITS, isUuid, readJsonBody, validateChatMessages } from '@/app/utils/request-limits';

export const dynamic = 'force-dynamic';

// Stores the visitor's conversation under `chat:{chatId}`; the browser keeps one chatId per chat session, so
// each new turn overwrites the same record. Nothing is written unless the whole body is valid.
export async function POST(req: Request) {
  const body = await readJsonBody(req, LOG_CHAT_LIMITS.maxBodyBytes);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  const { messages, chatId } = (body.value ?? {}) as { messages?: unknown; chatId?: unknown };
  if (!isUuid(chatId)) {
    return NextResponse.json({ error: 'A valid chatId is required' }, { status: 400 });
  }
  const parsed = validateChatMessages(messages, LOG_CHAT_LIMITS);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });

  try {
    // The server sets the timestamp: the browser's clock is not trusted.
    await saveChat(chatId, { id: chatId, timestamp: new Date().toISOString(), messages: parsed.value });
    return NextResponse.json({ success: true, logId: chatId });
  } catch (error) {
    console.error('Error logging chat to Redis:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
