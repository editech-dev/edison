import { NextResponse } from 'next/server';
import { toRepositoryContext } from '@/app/utils/agent-context';
import { getAgentSystemInstruction } from '@/app/utils/agent-prompt';

export const dynamic = 'force-dynamic'; // Ensure it's not cached at build time
// Leaves room for the background refresh scheduled with `after()`; the response itself never waits on it.
export const maxDuration = 60;

export async function GET() {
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
