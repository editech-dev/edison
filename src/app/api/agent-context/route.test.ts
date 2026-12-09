// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/app/utils/agent-prompt', () => ({
  getAgentSystemInstruction: vi.fn(async () => ({ systemInstruction: 'persona', repositories: [], profile: {} })),
}));

const get = async (authorization?: string) => {
  const { GET } = await import('./route');
  return GET(new Request('http://localhost/api/agent-context', { headers: authorization ? { authorization } : {} }));
};

describe('GET /api/agent-context', () => {
  beforeEach(() => {
    process.env.ADMIN_API_TOKEN = 'admin-test-token';
  });
  afterEach(() => {
    delete process.env.ADMIN_API_TOKEN;
  });

  it('is not public: answers 401 without the admin token', async () => {
    expect((await get()).status).toBe(401);
    expect((await get('Bearer wrong')).status).toBe(401);
  });

  it('fails closed when no admin token is configured', async () => {
    delete process.env.ADMIN_API_TOKEN;
    expect((await get('Bearer ')).status).toBe(401);
  });

  it('returns the prompt to the admin', async () => {
    const response = await get('Bearer admin-test-token');
    expect(response.status).toBe(200);
    expect((await response.json()).systemInstruction).toBe('persona');
  });
});
