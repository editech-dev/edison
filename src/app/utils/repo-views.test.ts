// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Counters and visitor sets in memory, keyed like Redis.
const counts = new Map<string, number>();
const viewers = new Map<string, Set<string>>();
vi.mock('@/app/utils/redis', () => ({
  getMultipleViews: vi.fn(async (slugs: string[]) => Object.fromEntries(slugs.map((s) => [s, counts.get(s) ?? 0]))),
  hasViewed: vi.fn(async (slug: string, id: string) => viewers.get(slug)?.has(id) ?? false),
  incrementView: vi.fn(async (slug: string, id: string) => {
    const set = viewers.get(slug) ?? new Set<string>();
    viewers.set(slug, set);
    if (!set.has(id)) {
      set.add(id);
      counts.set(slug, (counts.get(slug) ?? 0) + 1);
    }
    return counts.get(slug) ?? 0;
  }),
}));
vi.mock('@/data/renamed-repos.json', () => ({ default: { 'kali-docker-pentest-lab': 'Egeon' } }));

import { countRepoView, getRepoViews, getReposViews, viewNames } from './repo-views';

describe('repository views across a rename', () => {
  beforeEach(() => {
    counts.clear();
    viewers.clear();
    counts.set('kali-docker-pentest-lab', 40);
    viewers.set('kali-docker-pentest-lab', new Set(['old-visitor']));
    counts.set('alpha', 5);
  });

  it('adds the views of the previous name, without moving any key', async () => {
    expect(viewNames('Egeon')).toEqual(['Egeon', 'kali-docker-pentest-lab']);
    expect(await getRepoViews('Egeon')).toBe(40);
    expect(await getReposViews(['Egeon', 'alpha'])).toEqual({ Egeon: 40, alpha: 5 });
    expect(counts.get('kali-docker-pentest-lab')).toBe(40);
  });

  it('counts a new visitor once under the new name and returns the total', async () => {
    expect(await countRepoView('Egeon', 'new-visitor')).toBe(41);
    expect(await countRepoView('Egeon', 'new-visitor')).toBe(41);
    expect(counts.get('Egeon')).toBe(1);
  });

  it('does not count again a visitor already counted under the previous name', async () => {
    expect(await countRepoView('Egeon', 'old-visitor')).toBe(40);
    expect(counts.get('Egeon')).toBeUndefined();
  });

  it('leaves repositories that were never renamed as before', async () => {
    expect(viewNames('alpha')).toEqual(['alpha']);
    expect(await countRepoView('alpha', 'v')).toBe(6);
  });
});
