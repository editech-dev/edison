import { NextResponse } from 'next/server';
import { countRepoView, getRepoViews } from '@/app/utils/repo-views';
import { getKnownRepository } from '@/app/utils/github';
import { isRepoSlug, isUuid, readJsonBody } from '@/app/utils/request-limits';

type Context = { params: Promise<{ slug: string }> };

const MAX_BODY_BYTES = 1024;

/**
 * The slug must look like a repository name and be a published repository: no arbitrary Redis keys, and the
 * lookup never calls GitHub. Returns the repository's canonical name (one counter whatever the URL's casing).
 */
async function checkSlug(slug: string | undefined): Promise<{ name: string } | { error: NextResponse }> {
  if (!isRepoSlug(slug)) {
    return { error: NextResponse.json({ message: 'Invalid repository name' }, { status: 400 }) };
  }
  try {
    const repo = await getKnownRepository(slug);
    if (!repo) return { error: NextResponse.json({ message: 'Repository not found' }, { status: 404 }) };
    return { name: repo.name };
  } catch (error) {
    console.error(`API Error checking repository ${slug}:`, error instanceof Error ? error.message : error);
    return { error: NextResponse.json({ message: 'Repository lookup failed' }, { status: 503 }) };
  }
}

// POST: counts one view per visitor (uniqueId, a UUID kept in a cookie).
export async function POST(request: Request, context: Context) {
  const checked = await checkSlug((await context.params).slug);
  if ('error' in checked) return checked.error;
  const slug = checked.name;

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) return NextResponse.json({ message: body.error }, { status: body.status });
  const uniqueId = (body.value as { uniqueId?: unknown } | null)?.uniqueId;
  if (!isUuid(uniqueId)) {
    return NextResponse.json({ message: 'A valid uniqueId is required in body' }, { status: 400 });
  }

  try {
    const newViews = await countRepoView(slug, uniqueId);

    // Refresh the list and the detail page so they show the new count.
    try {
      const { revalidatePath } = await import('next/cache');
      revalidatePath('/repositories');
      revalidatePath(`/repositories/${slug}`);
    } catch (err) {
      console.error('Error revalidating path:', err);
    }

    return NextResponse.json({ views: newViews });
  } catch (error) {
    console.error(`API Error incrementing view for slug ${slug}:`, error);
    return NextResponse.json({ message: 'Error incrementing view count' }, { status: 500 });
  }
}

// GET: current view count.
export async function GET(_request: Request, context: Context) {
  const checked = await checkSlug((await context.params).slug);
  if ('error' in checked) return checked.error;
  const slug = checked.name;

  try {
    const views = await getRepoViews(slug);
    return NextResponse.json({ views });
  } catch (error) {
    console.error(`API Error getting views for slug ${slug}:`, error);
    return NextResponse.json({ message: 'Error fetching view count' }, { status: 500 });
  }
}
