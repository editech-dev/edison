// View counts of repositories, including the names a repository had before a rename
// (`src/data/renamed-repos.json`, old name → new name). The old counters are only read, never moved:
// renaming does not need any write to the stored data.
import renamedRepos from '@/data/renamed-repos.json';
import { getMultipleViews, hasViewed, incrementView } from '@/app/utils/redis';

const RENAMED: Record<string, string> = renamedRepos;

/** Every name whose counter belongs to `slug`: itself first, then its previous names. */
export const viewNames = (slug: string): string[] => [
  slug,
  ...Object.keys(RENAMED).filter((oldName) => RENAMED[oldName].toLowerCase() === slug.toLowerCase()),
];

export const getReposViews = async (slugs: string[]): Promise<Record<string, number>> => {
  const counts = await getMultipleViews([...new Set(slugs.flatMap(viewNames))]);
  return Object.fromEntries(slugs.map((slug) => [slug, viewNames(slug).reduce((sum, name) => sum + (counts[name] ?? 0), 0)]));
};

export const getRepoViews = async (slug: string): Promise<number> => (await getReposViews([slug]))[slug];

/** Counts a visit once per visitor, also when the visitor was counted under a previous name. */
export const countRepoView = async (slug: string, userId: string): Promise<number> => {
  const previous = viewNames(slug).slice(1);
  if (previous.length === 0) return incrementView(slug, userId);
  for (const oldName of previous) {
    if (await hasViewed(oldName, userId)) return getRepoViews(slug);
  }
  await incrementView(slug, userId);
  return getRepoViews(slug);
};
