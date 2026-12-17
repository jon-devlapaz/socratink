import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { systemPrompt } from '../../../src/learning/chat-policy.ts';
import { provenance } from '../../tutor/provenance.ts';

// Failure case: a saved result that does not say which commit and prompt it measured, so a
// score drop cannot be split into a system change and a test change.
test('a result records the commit under test and a hash of the tutor system prompt', () => {
	const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
	const recorded = provenance();
	assert.equal(recorded.commit, head);
	assert.equal(typeof recorded.dirty, 'boolean');
	assert.equal(recorded.promptSha256, createHash('sha256').update(systemPrompt).digest('hex'));
	assert.notEqual(provenance(`${systemPrompt}\nOne more rule.`).promptSha256, recorded.promptSha256);
});
