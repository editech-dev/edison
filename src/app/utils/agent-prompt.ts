import fs from 'fs';
import path from 'path';
import { getPublicRepositories } from '@/app/utils/github';
import { getCvProfile } from '@/app/utils/redis';
import { buildSystemInstruction } from '@/app/utils/agent-context';

/**
 * CyberStack's system prompt, composed on the server: persona (XML) + profile + public repositories from the
 * cache (never waits for GitHub or Gemini). The chat route always uses this one and never a prompt sent by the
 * browser, so the Gemini key cannot be reused with a foreign prompt.
 */
export async function getAgentSystemInstruction() {
  const repositories = await getPublicRepositories(true);
  const profile = await getCvProfile();
  const template = fs.readFileSync(path.join(process.cwd(), 'src/app/utils/expert_persona.xml'), 'utf8');
  return { systemInstruction: buildSystemInstruction(template, profile, repositories), repositories, profile };
}
