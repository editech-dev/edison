import { NextResponse } from 'next/server';
import { isAdminRequest } from '@/app/utils/admin-auth';
import { triggerRefresh } from '@/app/utils/github';

export const dynamic = 'force-dynamic';
// The refresh runs after the response (`after()`) and needs the 60 s limit.
export const maxDuration = 60;

// Admin-only: refresh the published repositories now (e.g. right after editing a README) instead of
// waiting for the hourly refresh. Spends GitHub requests and, if texts changed, Gemini translations.
export async function POST(req: Request) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const result = await triggerRefresh();
  if (result === 'busy') {
    return NextResponse.json({ error: 'A refresh is already running or cooling down' }, { status: 409 });
  }
  if (result === 'unavailable') {
    return NextResponse.json({ error: 'Refresh could not be scheduled' }, { status: 500 });
  }
  return NextResponse.json({ scheduled: true }, { status: 202 });
}
