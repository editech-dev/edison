// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

const countRepoView = vi.fn(async () => 8);
const getRepoViews = vi.fn(async () => 7);
// Known repositories are matched ignoring case and returned with their canonical name.
const getKnownRepository = vi.fn(async (name: string) => (name.toLowerCase() === 'asset-forge' ? { name: 'asset-forge' } : null));
// The lookup that may call GitHub must never be used by this public route.
const getRepositoryByName = vi.fn();
vi.mock('@/app/utils/repo-views', () => ({ countRepoView, getRepoViews }));
vi.mock('@/app/utils/github', () => ({ getKnownRepository, getRepositoryByName }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const VISITOR = '4f16e434-295c-4149-8fba-2aec82f95245';
const ctx = (slug: string) => ({ params: Promise.resolve({ slug }) });
const post = async (slug: string, body: string) => {
  const { POST } = await import('./route');
  return POST(new Request(`http://localhost/api/views/${slug}`, { method: 'POST', body }), ctx(slug));
};

describe('/api/views/[slug]', () => {
  beforeEach(() => {
    countRepoView.mockClear();
    getRepoViews.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('counts a view of a published repository for a valid visitor id', async () => {
    const response = await post('asset-forge', JSON.stringify({ uniqueId: VISITOR }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ views: 8 });
    expect(countRepoView).toHaveBeenCalledWith('asset-forge', VISITOR);
  });

  it.each([
    ['a slug that is not a repository name', 'views:x', JSON.stringify({ uniqueId: VISITOR }), 400],
    ['a repository that is not published', 'does-not-exist', JSON.stringify({ uniqueId: VISITOR }), 404],
    ['a missing uniqueId', 'asset-forge', '{}', 400],
    ['a uniqueId that is not a UUID', 'asset-forge', JSON.stringify({ uniqueId: 'x'.repeat(500) }), 400],
    ['invalid JSON', 'asset-forge', '{bad', 400],
  ])('rejects %s without writing to Redis', async (_label, slug, body, status) => {
    const response = await post(slug, body);
    expect(response.status).toBe(status);
    expect(countRepoView).not.toHaveBeenCalled();
  });

  it('reads the count only for published repositories', async () => {
    const { GET } = await import('./route');
    expect((await GET(new Request('http://localhost/api/views/asset-forge'), ctx('asset-forge'))).status).toBe(200);
    expect((await GET(new Request('http://localhost/api/views/nope'), ctx('nope'))).status).toBe(404);
    expect((await GET(new Request('http://localhost/api/views/a%2Fb'), ctx('a/b'))).status).toBe(400);
    expect(getRepoViews).toHaveBeenCalledTimes(1);
  });

  it('counts every casing of the URL under the canonical name and never asks GitHub', async () => {
    const response = await post('Asset-Forge', JSON.stringify({ uniqueId: VISITOR }));
    expect(response.status).toBe(200);
    expect(countRepoView).toHaveBeenCalledWith('asset-forge', VISITOR);
    expect(getRepositoryByName).not.toHaveBeenCalled();
  });
});
