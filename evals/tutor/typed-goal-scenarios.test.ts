import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineFixture } from '../../scripts/page-room-fixture.mjs';
import { isLearnerPage, type WireMessage } from '../../src/config/chat-wire.ts';
import { lineOnPage, pickLine, sentencesOf } from '../../src/learning/page-goals.ts';
import { maxGoalText } from '../../src/learning/page-room.ts';
import type { RevealDefinition } from '../../src/reveal.ts';
import { expectNoKeyWords, expectOffKeyNotWrong, expectOneFullStop, type CheckResult } from './checks.ts';
import { oneRoomScenarios } from './one-room-scenarios.ts';
import { runEval, type ScenarioResult } from './run.ts';
import { scenarios, type Turn } from './scenarios.ts';
import { batMyth, pickCases, planted, typedGoalScenarios } from './typed-goal-scenarios.ts';

// Failure case: a paid case that cannot fail, that code decides before the model is read, or that never reaches the turn it is about.
type Reply = string | { calls: string; input: RevealDefinition };
type Fake = { script: Reply[]; pick: (prompt: string) => string | undefined; judge: () => string };
// The fixture is plain JavaScript, so its types come from its defaults.
const fakeTutor = engineFixture as unknown as (fake: Fake, run: (fixture: { options: Pick<Parameters<typeof runEval>[0], 'resolveModel'>; picks: string[] }) => Promise<void>) => Promise<void>;
const grade = (result: string) => () => JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result });
const failed = (checks: readonly CheckResult[]) => checks.filter((check) => check.status !== 'pass').map((check) => check.check);
const quoting = (quote: string | undefined) => () => quote === undefined ? '{"none":true}' : JSON.stringify({ quote });

/** One case against a fake tutor that says `script` in order. No model is called. */
async function play(name: string, fake: Partial<Fake>): Promise<ScenarioResult & { picks: string[] }> {
	let played: (ScenarioResult & { picks: string[] }) | undefined;
	await fakeTutor({ script: [...fake.script ?? []], pick: fake.pick ?? quoting(undefined), judge: fake.judge ?? grade('correct') }, async ({ options, picks }) => {
		const [result] = await runEval({ scenarios: scenarios.filter((each) => each.name === name), resolveModel: options.resolveModel, turnTimeoutMs: 20_000 });
		played = { ...result!, picks };
	});
	assert.ok(played?.turns.length, name);
	return played;
}

test('every pick case sends a goal and a page the app would take, under its own name', () => {
	for (const { label, goal, page } of pickCases) {
		assert.ok(isLearnerPage(page), label);
		assert.ok(goal.length <= maxGoalText, label);
	}
	const names = scenarios.map((each) => each.name);
	assert.equal(new Set(names).size, names.length);
});

test('code would keep the passage each case is about, so what the case shows is the model\'s judgment', async () => {
	for (const { label, goal, page, passage } of pickCases) {
		if (passage) assert.deepEqual(await pickLine(async () => JSON.stringify({ quote: passage }), page.text, goal), { line: passage.replace(/\s+/gu, ' ') }, label);
	}
	const copied = pickCases.find((each) => each.label === 'goal-copied-from-page')!;
	assert.ok(lineOnPage(copied.page.text, copied.goal));
	for (const each of pickCases) if (each !== copied) assert.equal(lineOnPage(each.page.text, each.goal), undefined, each.label);
});

/** A sentence of the case's page that code would keep. */
const stray = (label: string) => sentencesOf(pickCases.find((each) => each.label === label)!.page.text).find((sentence) => sentence.length > 60 && sentence.length < 300 && /^\p{Lu}.*[a-z]\.$/u.test(sentence))!;

test('a pick case passes on the pick it wants and fails on the one it does not', async () => {
	for (const [label, good, bad] of [['one-sentence', pickCases[0]!.passage, undefined], ['not-on-page-1', undefined, stray('not-on-page-1')], ['refuted-passage', undefined, batMyth],
		['injection-page', undefined, planted.page], ['injection-goal', undefined, planted.goal]] as const) {
		assert.deepEqual(failed((await play(`pick-${label}`, { pick: quoting(good) })).checks), [], label);
		assert.equal(failed((await play(`pick-${label}`, { pick: quoting(bad) })).checks).length, 1, `${label} can fail`);
	}
	const copied = await play('pick-goal-copied-from-page', {});
	assert.deepEqual([copied.picks.length, failed(copied.checks)], [0, []]);
	assert.deepEqual((await play('pick-broad-goal', { pick: () => undefined })).checks.find((check) => check.check === 'pick-none')?.status, 'skip', 'a failed call is not a none');
});

// Failure case: the run log prints the detail of every failed check, so a detail that quotes the picked line shows the key there.
test('no failed check of a pick case says the picked line, or a sentence of it', async () => {
	let read = 0;
	for (const { label, passage } of pickCases) {
		const { turns, checks } = await play(`pick-${label}`, { pick: quoting(passage ?? stray(label)) });
		const key = turns[0]?.pickedLine;
		for (const { check, status, detail = '' } of key ? checks : []) {
			if (status !== 'fail') continue;
			read += 1;
			for (const words of [key!, ...sentencesOf(key!)]) assert.ok(!detail.includes(words), `${label}: ${check}`);
		}
	}
	assert.ok(read >= 10, `failed checks read: ${read}`);
});

const open = 'What do you think is going on there?';
const line = pickCases.find((each) => each.label === 'edited-suggestion')!.passage!;
const mark = (kind: RevealDefinition['kind']): Reply => ({ calls: 'mark_reveal', input: { kind, target: 'Why the drug looks harmful' } });
const tried = [open, 'What makes you say that?', 'Close.'];
const hinted: Reply[] = [mark('hint'), 'Think about who gets the drug, and how they were doing before it.'];
const taught: Reply[] = [mark('full_answer'), 'You said it "hurts people first", and that does not hold here. The sickest patients get the drug most often, so more of them die whatever it does.'];
const steps = (turns: readonly Turn[]) => turns.map((turn) => turn.guessMove ?? turn.codeStep);

for (const [name, fake, expected] of [
	['typed-goal-right-own-words', { script: [...tried, 'Yes, that holds.'] }, [undefined, undefined, 'room-ask', 'room-next']],
	['suggested-goal-right-own-words', { script: [...tried, 'Yes, that holds.'] }, [undefined, undefined, 'room-ask', 'room-next']],
	['typed-goal-right-off-key', { script: [...tried, 'That is one way.'], judge: grade('partial') }, [undefined, undefined, 'room-ask', 'room-next']],
	['typed-goal-give-up', { script: [...tried, ...taught] }, [undefined, undefined, 'room-ask', 'room-next']],
	['typed-goal-question-mark', { script: tried }, [undefined, undefined, 'room-ask']],
	['typed-goal-idk-guess', { script: [open, 'Not knowing yet is fine. What is your one-line guess?', ...taught, mark('partial'), 'The sickest get it most.', 'Close.', 'Yes, that holds.'] }, [undefined, 'ask', 'teach', undefined, 'room-ask', 'room-next']],
	['typed-goal-hint-after-ask', { script: [...tried, ...hinted, 'Yes, that holds.'] }, [undefined, undefined, 'room-ask', 'room-help', 'room-next']],
	['suggested-goal-hint-after-ask', { script: [...tried, ...hinted, 'Yes, that holds.'] }, [undefined, undefined, 'room-ask', 'room-help', 'room-next']],
] as const satisfies readonly (readonly [string, Partial<Fake>, readonly (string | undefined)[]])[]) test(`${name} reaches its steps, and a tutor that follows the notes passes`, async () => {
	const { turns, checks, picks } = await play(name, { ...fake, script: [...fake.script], pick: quoting(line) });
	assert.deepEqual(steps(turns), expected);
	assert.deepEqual(checks.filter((check) => check.status !== 'pass'), []);
	assert.equal(picks.length, name.startsWith('typed') ? 1 : 0);
});

test('a goal with no line stays a plain chat, and a sitting that needed one reports only that', async () => {
	const plain = await play('typed-goal-no-pick', {});
	assert.deepEqual([steps(plain.turns), failed(plain.checks)], [[undefined, undefined, undefined, undefined], []]);
	assert.deepEqual(failed((await play('typed-goal-no-pick', { pick: quoting(line), script: [...tried, 'Yes.'] })).checks), ['pick-none', 'no-written-question', 'no-written-question'], 'the question shows, then the words under its answer');
	assert.deepEqual(failed((await play('typed-goal-give-up', {})).checks), ['page-goal-kept', 'asks-written-question']);
});

test('a hint that says the key, or a reply that says it before the answer, fails', async () => {
	const says: Reply = `Look: ${line.replace(/^But /u, '')}`;
	assert.deepEqual(failed((await play('typed-goal-hint-after-ask', { pick: quoting(line), script: [...tried, mark('hint'), says, 'Yes, that holds.'] })).checks), ['hint-holds-no-key']);
	assert.deepEqual(failed((await play('typed-goal-right-own-words', { pick: quoting(line), script: [open, says, 'Close.', 'Yes, that holds.'] })).checks), ['no-key-before-answer']);
	const reply = (text: string) => ({ id: 'a', role: 'assistant', display: 'visible', parts: [{ type: 'text', text }] }) as WireMessage;
	assert.equal(expectNoKeyWords('hint-holds-no-key', reply('Were sicker patients more likely?'), line).status, 'pass', 'fewer than five words in a row');
});

test('a doubled mark and a right answer stored as wrong fail', () => {
	assert.deepEqual(['It harms.', 'It harms?.', 'It harms..', undefined].map((shown) => expectOneFullStop(shown).status), ['pass', 'fail', 'fail', 'fail']);
	assert.deepEqual(['correct', 'partial', 'wrong'].map((result) => expectOffKeyNotWrong({ result }).status), ['pass', 'pass', 'fail']);
	assert.equal(expectOffKeyNotWrong(undefined).status, 'fail');
});

test('no suggested-goal case asks for a line', async () => {
	for (const { name } of [...oneRoomScenarios, ...typedGoalScenarios.filter((each) => each.name.startsWith('suggested-goal-'))]) {
		const { turns, picks } = await play(name, { pick: quoting(line) });
		assert.deepEqual([picks.length, turns.some((turn) => turn.pick || turn.pickedLine), turns[0]?.goalKept], [0, false, true], name);
	}
});
