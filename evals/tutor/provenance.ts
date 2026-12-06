// What a saved eval result was measured with, so a score change can be traced to the
// system or to the test. The ref under test checks this out, so it hashes that ref's prompt.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { systemPrompt } from '../../src/learning/chat-policy.ts';

export type Provenance = { commit?: string; dirty?: boolean; promptSha256: string };

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

function git(args: readonly string[]): string | undefined {
	try {
		return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
	} catch {
		return undefined;
	}
}

/** The commit, whether tracked files differ from it, and a hash of the tutor's system prompt. */
export function provenance(prompt = systemPrompt): Provenance {
	const commit = git(['rev-parse', 'HEAD'])?.trim();
	const status = commit ? git(['status', '--porcelain', '--untracked-files=no']) : undefined;
	return { ...(commit ? { commit } : {}), ...(status === undefined ? {} : { dirty: status.trim() !== '' }), promptSha256: sha256(prompt) };
}
