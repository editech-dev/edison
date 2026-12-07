// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { CHAT_LIMITS, isRepoSlug, isUuid, readJsonBody, validateChatMessages } from './request-limits';

const msg = (role: string, content: unknown) => ({ role, content });

describe('isUuid / isRepoSlug', () => {
  it('accepts UUIDs and rejects anything else', () => {
    expect(isUuid('4f16e434-295c-4149-8fba-2aec82f95245')).toBe(true);
    for (const bad of ['', 'abc', 'chat:1', '4f16e434-295c-4149-8fba-2aec82f9524', 42, null, undefined]) {
      expect(isUuid(bad)).toBe(false);
    }
  });

  it('accepts repository names and rejects paths, keys and reserved names', () => {
    for (const ok of ['asset-forge', 'AirBnB_clone', 'stack.dev', 'a']) expect(isRepoSlug(ok)).toBe(true);
    for (const bad of ['', '.', '..', 'a/b', 'views:x', 'a b', 'x'.repeat(101), undefined]) {
      expect(isRepoSlug(bad)).toBe(false);
    }
  });
});

describe('validateChatMessages', () => {
  it('keeps only role and content of valid messages', () => {
    const result = validateChatMessages([{ role: 'user', content: 'Hola', extra: true }, msg('assistant', 'Edison...')]);
    expect(result).toEqual({ ok: true, value: [msg('user', 'Hola'), msg('assistant', 'Edison...')] });
  });

  it.each([
    ['not an array', 'x', 400],
    ['empty', [], 400],
    ['unknown role', [msg('system', 'x')], 400],
    ['blank content', [msg('user', '   ')], 400],
    ['non-string content', [msg('user', { text: 'x' })], 400],
    ['null item', [null], 400],
    ['too many messages', Array.from({ length: CHAT_LIMITS.maxMessages + 1 }, () => msg('user', 'x')), 413],
    ['user message too long', [msg('user', 'a'.repeat(CHAT_LIMITS.maxUserChars + 1))], 413],
    ['assistant message too long', [msg('user', 'x'), msg('assistant', 'a'.repeat(CHAT_LIMITS.maxAssistantChars + 1))], 413],
  ])('rejects %s', (_label, input, status) => {
    expect(validateChatMessages(input)).toMatchObject({ ok: false, status });
  });

  it('rejects a conversation over the total size', () => {
    const big = Array.from({ length: 6 }, () => msg('assistant', 'a'.repeat(CHAT_LIMITS.maxAssistantChars)));
    expect(validateChatMessages([msg('user', 'x'), ...big])).toMatchObject({ ok: false, status: 413 });
  });
});

describe('readJsonBody', () => {
  const req = (body: string, headers: Record<string, string> = {}) =>
    new Request('http://localhost/x', { method: 'POST', body, headers });

  it('parses JSON within the limit', async () => {
    expect(await readJsonBody(req('{"a":1}'), 100)).toEqual({ ok: true, value: { a: 1 } });
  });
  it('answers 400 to invalid JSON', async () => {
    expect(await readJsonBody(req('{bad'), 100)).toMatchObject({ ok: false, status: 400 });
  });
  it('answers 413 when the declared or the real size is over the limit', async () => {
    expect(await readJsonBody(req('{}', { 'content-length': '5000' }), 100)).toMatchObject({ ok: false, status: 413 });
    expect(await readJsonBody(req(JSON.stringify({ a: 'x'.repeat(200) })), 100)).toMatchObject({ ok: false, status: 413 });
  });
});
