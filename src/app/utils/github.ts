// src/app/utils/github.ts
//
// Two separate paths:
// - READ (request path): getPublicRepositories / getRepositoryByName. They answer from the Redis
//   snapshot (even when stale) or from the static bilingual fallback. They never call Gemini, and
//   only call GitHub (with a short timeout) for a single repository that is not known anywhere.
// - REFRESH (background, via `after()`): refreshPublicRepositories fetches GitHub, translates what
//   changed with Gemini and stores a new snapshot. A failed translation is never stored. If the text
//   did not change, the previous version is kept; if it changed, the new original text is published in
//   both languages until the translation succeeds (an updated README never stays old). Either way the
//   snapshot is marked incomplete so the translation is retried later. Saving a snapshot invalidates the
//   cached repository pages, so the next visit renders it.
import { cache } from 'react';
import { isRepoSlug } from './request-limits';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getCachedData, cacheData, deleteCachedData, acquireLock, releaseLock, isLockHeld } from '@/app/utils/redis';
import fs from 'fs';
import { createHash } from 'crypto';
import path from 'path';
import { detectLanguage, translateText } from './translation';
import { detectLanguageLocal } from './language';

// --- Variables de Entorno y Constantes ---
const GITHUB_API_BASE_URL = process.env.GITHUB_API_URL || 'https://api.github.com';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const REPO_OWNER = process.env.GITHUB_REPO_OWNER;

const SNAPSHOT_KEY = 'github:repos:public:snapshot';
// Snapshot and translations never expire by time: a stale snapshot beats a slow page, and a translation is
// only replaced when the original text changes (so tokens are never spent twice on the same text).
const FRESH_FOR_MS = 60 * 60 * 1000; // same freshness as before: 1 hour
const INCOMPLETE_RETRY_MS = 5 * 60 * 1000; // pending translations that only lacked budget/time
// Translation failures per repository and text version: wait 5 min, 1 h, 24 h; give up after 4 attempts
// until the original text changes. Never retried in a loop.
const TRANSLATION_RETRY_DELAYS_MS = [5 * 60 * 1000, 60 * 60 * 1000, 24 * 60 * 60 * 1000];
const MAX_TRANSLATION_ATTEMPTS = TRANSLATION_RETRY_DELAYS_MS.length + 1;
// New translations per refresh (cache hits are free and not counted).
const MAX_TRANSLATIONS_PER_REFRESH = 5;
const FAILURE_KEY_PREFIX = 'github:translation-failure:';
const QUOTA_RETRY_MS = 60 * 60 * 1000;

const isQuotaError = (err: unknown) => {
  const status = (err as { status?: number })?.status;
  const message = err instanceof Error ? err.message : String(err);
  return status === 429 || /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(message);
};
const REFRESH_LOCK_KEY = 'github:repos:refresh-lock';
const REFRESH_LOCK_TTL_SECONDS = 120;
// Stop translating and save progress well before the 60 s maxDuration of the routes that refresh
// (one translation can take ~20 s with Gemini's rate-limit backoff).
const REFRESH_BUDGET_MS = 25_000;
const GITHUB_REFRESH_TIMEOUT_MS = 8_000;
const GITHUB_REQUEST_TIMEOUT_MS = 2_500; // request path: never make a visitor wait on GitHub
const MIN_README_LENGTH = 100;

// --- Interfaces ---
export interface GitHubRepository {
  id: number;
  name: string;
  full_name?: string;
  html_url: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  updated_at: string;
  /** Branch that relative README images and links resolve against (absent in older snapshots: `main`). */
  default_branch?: string;
  private?: boolean;
  visibility?: string;
}

export interface BilingualContent {
  description: string | null;
  readme: string | null;
}

export interface BilingualRepository extends GitHubRepository {
  originalLanguage: 'es' | 'en';
  languageChangeNotified?: boolean;
  /** false for a placeholder that copies the original text in both languages (never a real translation). */
  translated?: boolean;
  es: BilingualContent;
  en: BilingualContent;
}

export interface RepositoriesSnapshot {
  generatedAt: number;
  /** false while some translation is still pending a retry. */
  complete: boolean;
  /** When the next pending translation may be retried (absent when nothing is pending). */
  retryAt?: number;
  repos: BilingualRepository[];
}

interface TranslationFailure {
  hash: string;
  attempts: number;
  nextRetryAt: number;
}

export const textHash = (description: string | null, readme: string | null) =>
  createHash('sha256').update(`${description ?? ''}\n\n${readme ?? ''}`).digest('hex');

// --- Headers Comunes ---
const commonHeaders: HeadersInit = {
  Accept: 'application/vnd.github.v3+json',
  'X-GitHub-Api-Version': '2022-11-28',
};
if (GITHUB_TOKEN) {
  commonHeaders['Authorization'] = `Bearer ${GITHUB_TOKEN}`;
} else {
  console.warn('Missing GITHUB_TOKEN environment variable. GitHub API rate limits will be lower.');
}

interface FetchOptions {
  timeoutMs: number;
  fresh?: boolean; // bypass the fetch data cache (background refresh)
}

const githubFetch = (url: string, { timeoutMs, fresh }: FetchOptions, headers: HeadersInit = commonHeaders) =>
  fetch(url, {
    headers,
    signal: AbortSignal.timeout(timeoutMs),
    ...(fresh ? { cache: 'no-store' as const } : { next: { revalidate: 3600 } }),
  });

// --- README ---
const fetchReadme = async (repoName: string, options: FetchOptions): Promise<string | null> => {
  if (!REPO_OWNER || !repoName) {
    console.error('Missing REPO_OWNER or repoName for getReadmeContent');
    return null;
  }
  const url = `${GITHUB_API_BASE_URL}/repos/${REPO_OWNER}/${encodeURIComponent(repoName)}/readme`;
  try {
    const response = await githubFetch(url, options, { ...commonHeaders, Accept: 'application/vnd.github.raw+json' });
    if (response.ok) return await response.text();
    if (response.status !== 404) {
      console.error(`Failed to fetch README for ${repoName}: ${response.status} ${response.statusText}`);
    }
    return null;
  } catch (error) {
    console.error(`Error fetching README for ${repoName} from GitHub:`, error);
    return null;
  }
};

export const getReadmeContent = cache((repoName: string): Promise<string | null> =>
  fetchReadme(repoName, { timeoutMs: GITHUB_REQUEST_TIMEOUT_MS })
);

// --- Static bilingual fallback (src/data/bilingual-repos-fallback.json) ---
type FallbackEntry = Omit<BilingualRepository, 'description' | 'updated_at'> &
  Partial<Pick<BilingualRepository, 'description' | 'updated_at'>>;

let fallbackCache: Record<string, FallbackEntry> | null = null;

const loadFallbackMap = (): Record<string, FallbackEntry> => {
  if (fallbackCache) return fallbackCache;
  try {
    const filePath = path.join(process.cwd(), 'src/data/bilingual-repos-fallback.json');
    fallbackCache = fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, 'utf8')) : {};
  } catch (err) {
    console.error('[Github bilingual cache] Error reading fallback JSON:', err);
    fallbackCache = {};
  }
  return fallbackCache!;
};

const fromFallback = (entry: FallbackEntry): BilingualRepository => ({
  ...entry,
  description: entry.description ?? entry[entry.originalLanguage]?.description ?? null,
  updated_at: entry.updated_at ?? '',
});

const getFallbackRepositories = (): BilingualRepository[] =>
  Object.values(loadFallbackMap())
    .filter((entry) => (entry[entry.originalLanguage]?.readme?.length ?? 0) >= MIN_README_LENGTH)
    .map(fromFallback);

// The original text in both languages until a real translation exists (never stored as one).
const untranslated = (
  repo: GitHubRepository,
  readme: string | null,
  originalLanguage: 'es' | 'en' = detectLanguageLocal(`${repo.description ?? ''}\n\n${readme ?? ''}`)
): BilingualRepository => ({
  id: repo.id,
  name: repo.name,
  html_url: repo.html_url,
  language: repo.language,
  stargazers_count: repo.stargazers_count,
  updated_at: repo.updated_at,
  ...(repo.default_branch ? { default_branch: repo.default_branch } : {}),
  description: repo.description,
  originalLanguage,
  translated: false,
  es: { description: repo.description, readme },
  en: { description: repo.description, readme },
});

// --- Translation + per-repository cache (background only) ---
// Returns the bilingual repository and whether Gemini was called. Returns null when a translation is
// needed but not allowed in this run (budget). Throws when Gemini fails, so nothing half-translated is
// ever stored.
export async function processBilingualRepository(
  repoId: number,
  repoName: string,
  htmlUrl: string,
  programmingLang: string | null,
  stars: number,
  updatedAt: string,
  freshDescription: string | null,
  freshReadme: string | null,
  { allowTranslation = true, defaultBranch }: { allowTranslation?: boolean; defaultBranch?: string } = {}
): Promise<{ repo: BilingualRepository; translated: boolean } | null> {
  const cacheKey = `github:repo:bilingual:${repoName}`;
  const cached: BilingualRepository | null = await getCachedData(cacheKey);

  const cleanDescription = freshDescription || '';
  const cleanReadme = freshReadme || '';
  const combinedContentForDetection = `${cleanDescription}\n\n${cleanReadme}`.trim() || 'No content';
  const metadata = {
    id: repoId,
    name: repoName,
    html_url: htmlUrl,
    language: programmingLang,
    stargazers_count: stars,
    updated_at: updatedAt,
    description: freshDescription,
    ...(defaultBranch ? { default_branch: defaultBranch } : {}),
  };

  // 1. Same text as the cached version: reuse its translations (zero AI cost), refresh metadata.
  if (cached) {
    const cachedOriginalContent = cached[cached.originalLanguage];
    if (
      (cachedOriginalContent.description || '') === cleanDescription &&
      (cachedOriginalContent.readme || '') === cleanReadme
    ) {
      const refreshed = { ...cached, ...metadata };
      if (cached.stargazers_count !== stars || cached.updated_at !== updatedAt || cached.default_branch !== defaultBranch) {
        await cacheData(cacheKey, refreshed);
      }
      return { repo: refreshed, translated: false };
    }
  }

  // 2. Same text as the static pre-translated fallback.
  const localFallback = loadFallbackMap()[repoName];
  if (!cached && localFallback && localFallback.translated !== false) {
    const origContent = localFallback[localFallback.originalLanguage];
    if (origContent.description === freshDescription && origContent.readme === freshReadme) {
      const fromStatic = { ...fromFallback(localFallback), ...metadata };
      await cacheData(cacheKey, fromStatic);
      return { repo: fromStatic, translated: false };
    }
  }

  // 3. New or changed text: detect language and translate (only if this run still has budget).
  if (!allowTranslation) return null;
  console.log(`[Github bilingual cache] Translating ${repoName}...`);
  const detectedLang = await detectLanguage(combinedContentForDetection);
  const oppositeLang = detectedLang === 'es' ? 'en' : 'es';
  const translatedDescription = cleanDescription ? await translateText(cleanDescription, oppositeLang) : null;
  const translatedReadme = cleanReadme ? await translateText(cleanReadme, oppositeLang) : null;

  const languageChangeNotified = Boolean(cached && cached.originalLanguage !== detectedLang);
  if (languageChangeNotified) {
    console.warn(`[Language Change Warning] Repo "${repoName}" primary language changed from "${cached!.originalLanguage}" to "${detectedLang}".`);
  }

  const original = { description: freshDescription, readme: freshReadme };
  const translated = { description: translatedDescription, readme: translatedReadme };
  const result: BilingualRepository = {
    ...metadata,
    originalLanguage: detectedLang,
    ...(languageChangeNotified ? { languageChangeNotified } : {}),
    es: detectedLang === 'es' ? original : translated,
    en: detectedLang === 'en' ? original : translated,
  };

  await cacheData(cacheKey, result);
  return { repo: result, translated: true };
}

// True when a stored version was made from this same original text.
const hasSameText = (known: BilingualRepository, description: string | null, readme: string | null) => {
  const original = known[known.originalLanguage];
  return (original?.description || '') === (description || '') && (original?.readme || '') === (readme || '');
};

// --- Snapshot helpers ---
const isSnapshot = (value: unknown): value is RepositoriesSnapshot =>
  Boolean(value && typeof value === 'object' && Array.isArray((value as RepositoriesSnapshot).repos));

const needsRefresh = (snapshot: RepositoriesSnapshot, now = Date.now()) =>
  now - snapshot.generatedAt > FRESH_FOR_MS || (snapshot.retryAt !== undefined && now >= snapshot.retryAt);

const readSnapshot = async (): Promise<RepositoriesSnapshot | null> => {
  const value = await getCachedData(SNAPSHOT_KEY);
  return isSnapshot(value) ? value : null;
};

// Schedules a background refresh after the response is sent. Outside a request scope
// (e.g. generateStaticParams) `after` is unavailable, and during `next build` it is skipped on
// purpose: the build serves the snapshot or the static fallback and production refreshes later.
const scheduleRefresh = () => {
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  try {
    after(() => refreshPublicRepositories());
  } catch {
    // Not in a request/prerender scope.
  }
};

/**
 * Admin trigger: refreshes now, in the background, whatever the snapshot age. The per-run translation cap
 * still applies. Returns 'busy' when the refresh lock is held (a run in progress, or the cooldown a failed
 * run leaves): the scheduled run would be skipped, so the caller must not be told it was scheduled.
 * Returns 'unavailable' when no request scope is available to schedule it.
 */
export const triggerRefresh = async (): Promise<'scheduled' | 'busy' | 'unavailable'> => {
  if (await isLockHeld(REFRESH_LOCK_KEY)) return 'busy';
  try {
    after(() => refreshPublicRepositories());
    return 'scheduled';
  } catch {
    return 'unavailable';
  }
};

// --- REFRESH (background) ---
const fetchRepositoryList = async (): Promise<GitHubRepository[]> => {
  const url = `${GITHUB_API_BASE_URL}/users/${REPO_OWNER}/repos?type=public&sort=updated&per_page=100`;
  const response = await githubFetch(url, { timeoutMs: GITHUB_REFRESH_TIMEOUT_MS, fresh: true });
  if (!response.ok) {
    throw new Error(`Failed to fetch repository list: ${response.status} ${response.statusText}`);
  }
  return (await response.json()) as GitHubRepository[];
};

export async function refreshPublicRepositories(): Promise<RepositoriesSnapshot | null> {
  if (!REPO_OWNER) {
    console.error('Missing GITHUB_REPO_OWNER environment variable');
    return null;
  }
  if (!(await acquireLock(REFRESH_LOCK_KEY, REFRESH_LOCK_TTL_SECONDS))) {
    return null; // another refresh is already running
  }

  const deadline = Date.now() + REFRESH_BUDGET_MS;
  try {
    const list = await fetchRepositoryList();
    const withReadme = await Promise.all(
      list.map(async (repo) => ({
        repo,
        readme: await fetchReadme(repo.name, { timeoutMs: GITHUB_REFRESH_TIMEOUT_MS, fresh: true }),
      }))
    );
    const valid = withReadme.filter((item) => (item.readme?.length ?? 0) >= MIN_README_LENGTH);

    const previous = await readSnapshot();
    const previousByName = new Map(previous?.repos.map((repo) => [repo.name, repo]) ?? []);
    const fallback = loadFallbackMap();
    const knownVersion = (name: string) =>
      previousByName.get(name) ?? (fallback[name] ? fromFallback(fallback[name]) : undefined);

    // Published repositories whose text changed get the translation budget first; the snapshot keeps
    // GitHub's order.
    const changed = (item: (typeof valid)[number]) => {
      const known = knownVersion(item.repo.name);
      return Boolean(known && !hasSameText(known, item.repo.description, item.readme));
    };
    const order = valid.map((_, index) => index).sort((a, b) => Number(changed(valid[b])) - Number(changed(valid[a])));
    const results: BilingualRepository[] = new Array(valid.length);

    const repos: BilingualRepository[] = [];
    let translationsLeft = MAX_TRANSLATIONS_PER_REFRESH;
    let quotaHit = false;
    let retryAt: number | undefined;
    const scheduleRetry = (at: number) => {
      retryAt = retryAt === undefined ? at : Math.min(retryAt, at);
    };

    for (const index of order) {
      const { repo, readme } = valid[index];
      const hash = textHash(repo.description, readme);
      const failureKey = `${FAILURE_KEY_PREFIX}${repo.name}`;
      const storedFailure: TranslationFailure | null = await getCachedData(failureKey);
      const failure = storedFailure?.hash === hash ? storedFailure : null;
      const gaveUp = failure !== null && failure.attempts >= MAX_TRANSLATION_ATTEMPTS;
      const waiting = failure !== null && !gaveUp && Date.now() < failure.nextRetryAt;
      const allowTranslation = !gaveUp && !waiting && translationsLeft > 0 && Date.now() < deadline;

      try {
        const result = await processBilingualRepository(
          repo.id, repo.name, repo.html_url, repo.language,
          repo.stargazers_count, repo.updated_at, repo.description, readme,
          { allowTranslation, defaultBranch: repo.default_branch }
        );
        if (result) {
          if (result.translated) translationsLeft--;
          if (storedFailure) await deleteCachedData(failureKey); // resolved, or the text changed
          results[index] = result.repo;
          continue;
        }
        // Needs a translation that this run could not do.
        if (waiting) scheduleRetry(failure!.nextRetryAt);
        else if (!gaveUp) scheduleRetry(Date.now() + (quotaHit ? QUOTA_RETRY_MS : INCOMPLETE_RETRY_MS));
      } catch (err) {
        if (isQuotaError(err)) {
          // Quota or rate limit: not the repository's fault, so it does not count as an attempt (otherwise
          // someone exhausting the quota could make translations be abandoned). Stop translating in this run
          // and retry in an hour.
          translationsLeft = 0;
          quotaHit = true;
          scheduleRetry(Date.now() + QUOTA_RETRY_MS);
          console.error(`[Github bilingual cache] Gemini quota/rate limit while translating ${repo.name}; retrying later.`);
        } else {
        translationsLeft--;
        const attempts = (failure?.attempts ?? 0) + 1;
        const delay = TRANSLATION_RETRY_DELAYS_MS[attempts - 1];
        const nextRetryAt = delay === undefined ? Number.MAX_SAFE_INTEGER : Date.now() + delay;
        await cacheData(failureKey, { hash, attempts, nextRetryAt } satisfies TranslationFailure);
        if (delay !== undefined) scheduleRetry(nextRetryAt);
        console.error(
          `[Github bilingual cache] Could not translate ${repo.name} (attempt ${attempts}/${MAX_TRANSLATION_ATTEMPTS}); keeping the previous version:`,
          err instanceof Error ? err.message : err
        );
        }
      }

      // Not translated in this run: keep the previous version only if its text is still current.
      const known = knownVersion(repo.name);
      results[index] =
        known && hasSameText(known, repo.description, readme)
          ? { ...known, stargazers_count: repo.stargazers_count, updated_at: repo.updated_at, html_url: repo.html_url, ...(repo.default_branch ? { default_branch: repo.default_branch } : {}) }
          : untranslated(repo, readme, known?.originalLanguage);
    }
    repos.push(...results);

    const snapshot: RepositoriesSnapshot = {
      generatedAt: Date.now(),
      complete: retryAt === undefined,
      ...(retryAt !== undefined ? { retryAt } : {}),
      repos,
    };
    await cacheData(SNAPSHOT_KEY, snapshot);
    // The repository pages are cached (ISR, 1 h): invalidate them so the first visit after a refresh
    // already sees the new snapshot instead of the previous rendering.
    try {
      revalidatePath('/repositories', 'layout');
    } catch (err) {
      console.error('[Github bilingual cache] Could not revalidate the repository pages:', err);
    }
    console.log(
      `[Github bilingual cache] Snapshot refreshed: ${repos.length} repositories, ` +
        `${MAX_TRANSLATIONS_PER_REFRESH - translationsLeft} Gemini translations, pending retry: ${retryAt ? new Date(retryAt).toISOString() : 'none'}.`
    );
    await releaseLock(REFRESH_LOCK_KEY);
    return snapshot;
  } catch (error) {
    // The lock is kept until it expires: it doubles as a cooldown so an outage is not retried
    // on every request.
    console.error('[Github bilingual cache] Refresh failed; keeping the previous snapshot:', error);
    return null;
  }
}

// --- READ (request path) ---
// `scheduleRefreshIfStale` is only passed by routes that declare `maxDuration = 60` (/repositories, /api/chat and
// /api/agent-context), so the background refresh never runs inside a short default function limit.
export const getPublicRepositories = cache(async (scheduleRefreshIfStale = false): Promise<BilingualRepository[]> => {
  if (!REPO_OWNER) {
    console.error('Missing GITHUB_REPO_OWNER environment variable');
    return [];
  }

  const snapshot = await readSnapshot();
  if (snapshot) {
    if (scheduleRefreshIfStale && needsRefresh(snapshot)) scheduleRefresh();
    return snapshot.repos;
  }

  if (scheduleRefreshIfStale) scheduleRefresh();
  return getFallbackRepositories();
});

const findByName = <T extends { name: string }>(items: T[], repoName: string): T | undefined => {
  const lower = repoName.toLowerCase();
  return items.find((item) => item.name === repoName) ?? items.find((item) => item.name.toLowerCase() === lower);
};

// Local lookup only (snapshot, per-repo cache, static fallback): never calls GitHub. `final` is true when the
// snapshot exists, because then it is the whole published list and a miss means "does not exist".
const findLocalRepository = cache(async (repoName: string): Promise<{ repo: BilingualRepository | null; final: boolean }> => {
  // The snapshot is the published list: what is not in it does not exist for visitors (deleted,
  // private or filtered repositories), and unknown names never reach GitHub.
  const snapshot = await readSnapshot();
  if (snapshot) return { repo: findByName(snapshot.repos, repoName) ?? null, final: true };

  // No snapshot yet (first deploy, Redis empty or unavailable).
  const cachedRepo: BilingualRepository | null = await getCachedData(`github:repo:bilingual:${repoName}`);
  if (cachedRepo) return { repo: cachedRepo, final: true };

  const fallbackEntry = findByName(Object.values(loadFallbackMap()), repoName);
  return { repo: fallbackEntry ? fromFallback(fallbackEntry) : null, final: Boolean(fallbackEntry) };
});

/**
 * A published repository known without calling GitHub (snapshot, cache or static fallback). For public
 * write routes such as the view counter: an unknown name can never make the server spend its GitHub quota.
 */
export async function getKnownRepository(repoName: string): Promise<BilingualRepository | null> {
  if (!REPO_OWNER || !isRepoSlug(repoName)) return null;
  return (await findLocalRepository(repoName)).repo;
}

export const getRepositoryByName = cache(async (repoName: string): Promise<BilingualRepository | null> => {
  if (!REPO_OWNER) {
    console.error('Missing GITHUB_REPO_OWNER environment variable');
    return null;
  }
  // An impossible name cannot exist on GitHub: answer 404 without calling it.
  if (!isRepoSlug(repoName)) return null;

  const local = await findLocalRepository(repoName);
  if (local.final) return local.repo;

  // Unknown everywhere: ask GitHub directly, briefly. 404 means it does not exist; any other
  // failure is an error (it must not be reported as "not found").
  const url = `${GITHUB_API_BASE_URL}/repos/${REPO_OWNER}/${encodeURIComponent(repoName)}`;
  const response = await githubFetch(url, { timeoutMs: GITHUB_REQUEST_TIMEOUT_MS });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Failed to fetch repository details for ${repoName}: ${response.status} ${response.statusText}`);
  }
  const repoDetails = (await response.json()) as GitHubRepository;
  // The token can read private repositories: never publish one.
  if (repoDetails.private || (repoDetails.visibility && repoDetails.visibility !== 'public')) return null;
  const readme = await getReadmeContent(repoDetails.name);
  return untranslated(repoDetails, readme);
});
