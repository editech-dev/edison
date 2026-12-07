// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

const saveChat = vi.fn(async () => {});
vi.mock('@/app/utils/redis', () => ({ saveChat }));

const CHAT_ID = '4f16e434-295c-4149-8fba-2aec82f95245';
const post = async (body: string) => {
  const { POST } = await import('./route');
  return POST(new Request('http://localhost/api/log-chat', { method: 'POST', body }));
};

describe('POST /api/log-chat', () => {
  beforeEach(() => {
    saveChat.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('stores a valid conversation once, under its chatId and with the server time', async () => {
    const response = await post(JSON.stringify({ chatId: CHAT_ID, messages: [{ role: 'user', content: 'Hola' }], timestamp: '1999-01-01' }));
    expect(response.status).toBe(200);
    expect(saveChat).toHaveBeenCalledTimes(1);
    const [id, data] = saveChat.mock.calls[0] as unknown as [string, { timestamp: string; messages: unknown }];
    expect(id).toBe(CHAT_ID);
    expect(data.messages).toEqual([{ role: 'user', content: 'Hola' }]);
    expect(data.timestamp).not.toBe('1999-01-01');
  });

  it.each([
    ['invalid JSON (was a 500)', '{bad', 400],
    ['no chatId', JSON.stringify({ messages: [{ role: 'user', content: 'x' }] }), 400],
    ['a chatId that is not a UUID', JSON.stringify({ chatId: 'chat_index', messages: [{ role: 'user', content: 'x' }] }), 400],
    ['malformed messages', JSON.stringify({ chatId: CHAT_ID, messages: [{ role: 'user' }] }), 400],
    ['too many messages', JSON.stringify({ chatId: CHAT_ID, messages: Array.from({ length: 61 }, () => ({ role: 'user', content: 'x' })) }), 413],
    ['a body over 256 KB', JSON.stringify({ chatId: CHAT_ID, messages: [{ role: 'user', content: 'x' }], pad: 'x'.repeat(300 * 1024) }), 413],
  ])('rejects %s without writing to Redis', async (_label, body, status) => {
    const response = await post(body);
    expect(response.status).toBe(status);
    expect(saveChat).not.toHaveBeenCalled();
  });
});
