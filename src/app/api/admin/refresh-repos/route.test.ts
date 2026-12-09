// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const triggerRefresh = vi.fn(async (): Promise<'scheduled' | 'busy' | 'unavailable'> => 'scheduled');
vi.mock('@/app/utils/github', () => ({ triggerRefresh }));

const post = async (authorization?: string) => {
  const { POST } = await import('./route');
  return POST(new Request('http://localhost/api/admin/refresh-repos', { method: 'POST', headers: authorization ? { authorization } : {} }));
};

describe('POST /api/admin/refresh-repos', () => {
  beforeEach(() => {
    process.env.ADMIN_API_TOKEN = 'admin-test-token';
    triggerRefresh.mockClear();
  });
  afterEach(() => {
    delete process.env.ADMIN_API_TOKEN;
  });

  it('answers 401 without a valid admin token and does not refresh', async () => {
    expect((await post()).status).toBe(401);
    expect((await post('Bearer wrong')).status).toBe(401);
    expect(triggerRefresh).not.toHaveBeenCalled();
  });

  it('fails closed when no admin token is configured', async () => {
    delete process.env.ADMIN_API_TOKEN;
    expect((await post('Bearer ')).status).toBe(401);
    expect(triggerRefresh).not.toHaveBeenCalled();
  });

  it('schedules exactly one background refresh and answers 202', async () => {
    const response = await post('Bearer admin-test-token');
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ scheduled: true });
    expect(triggerRefresh).toHaveBeenCalledTimes(1);
  });

  it('reports an error when the refresh cannot be scheduled', async () => {
    triggerRefresh.mockResolvedValueOnce('unavailable');
    expect((await post('Bearer admin-test-token')).status).toBe(500);
  });

  it('answers 409 when a refresh is already running or cooling down (nothing would run)', async () => {
    triggerRefresh.mockResolvedValueOnce('busy');
    const response = await post('Bearer admin-test-token');
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'A refresh is already running or cooling down' });
  });
});
