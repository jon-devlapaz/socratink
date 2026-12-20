import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPlacementDraft } from '../src/ui/client/placement-draft.ts';

// The placement kept for this tab (placement-draft.ts). Failure case: a missing or broken saved answer lets a later
// answer, and its mark, come back under an earlier question (Astra, PR 632 round 7).

const store = new Map();
globalThis.sessionStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key) };
const questions = [{ roomId: 'base-case', prompt: 'First?' }, { roomId: 'recursive-step', prompt: 'Second?' }, { roomId: 'call-stack', prompt: 'Third?' }];

test('a gap in the saved answers keeps every later one out of place, and its words aside', () => {
	for (const gap of [null, { roomId: 'base-case', prompt: 'First?', mark: 'solid' }]) {
		store.clear();
		store.set('socratink-placement:u', JSON.stringify({ mapId: 'm', use: '', answers: [gap, { ...questions[1], said: 'Second words', mark: 'solid' }],
			draft: { ...questions[2], words: 'Third draft' } }));
		const kept = readPlacementDraft('u', 'm', questions);
		assert.deepEqual(kept.answers, []);
		assert.equal(kept.draft, '');
		assert.deepEqual(JSON.parse(store.get('socratink-placement-unmatched:u')).map((each) => each.words), ['Second words', 'Third draft']);
	}
});
