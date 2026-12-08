import { NextResponse } from 'next/server';
import { toRepositoryContext } from '@/app/utils/agent-context';
import { getAgentSystemInstruction } from '@/app/utils/agent-prompt';
import { isAdminRequest } from '@/app/utils/admin-auth';

export const dynamic = 'force-dynamic'; // Ensure it's not cached at build time
// Leaves room for the background refresh scheduled with `after()`; the response itself never waits on it.
export const maxDuration = 60;

// Debug view of the chat prompt. The chat composes it on the server and no client needs it, so it is
// admin-only (it exposes the whole persona and makes jailbreaks easier).
export async function GET(req: Request) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    // Repositories from the cache (never waits for GitHub or Gemini), profile and persona.
    const { systemInstruction, repositories, profile } = await getAgentSystemInstruction();

    return NextResponse.json({
      systemInstruction,
      context: {
        github: repositories.map(toRepositoryContext),
        profile,
      },
    });
  } catch (error) {
    console.error('Error generando contexto del agente:', error);
    return NextResponse.json(
      { error: 'Error interno generando contexto' },
      { status: 500 }
    );
  }
}
