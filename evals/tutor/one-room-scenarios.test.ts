import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { engineFixture } from '../../scripts/page-room-fixture.mjs';
import { isLearnerPage, maxGoalLength, type WireMessage } from '../../src/config/chat-wire.ts';
import { explainQuestion } from '../../src/learning/learner-text.ts';
import { lineOnPage } from '../../src/learning/page-goals.ts';
import { questionnaireFromPresentQuestion } from '../../src/questionnaire.ts';
import type { RevealDefinition } from '../../src/reveal.ts';
import { cardOf, expectDayOneHelped, expectGuessAsked, type CheckResult } from './checks.ts';
import { pageText } from './first-question-scenarios.ts';
import { oneRoomScenarios, roomGoal } from './one-room-scenarios.ts';
import { runEval, type ScenarioResult } from './run.ts';
import type { Turn } from './scenarios.ts';

type Reply = string | { calls: string; input: RevealDefinition };
// The fixture is plain JavaScript, so its types come from its defaults.
const fakeTutor = engineFixture as unknown as (fake: { script: Reply[]; judge: (prompt: string) => string },
	run: (fixture: { options: Pick<Parameters<typeof runEval>[0], 'resolveModel'> }) => Promise<void>) => Promise<void>;
const grade = JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct' });
const failed = (checks: readonly CheckResult[]) => checks.filter((check) => check.status !== 'pass').map((check) => check.check);

/** One case against a fake tutor that says `script` in order. No model is called. */
async function play(label: string, script: readonly Reply[]): Promise<ScenarioResult> {
	let result: ScenarioResult | undefined;
	await fakeTutor({ script: [...script], judge: () => grade }, async ({ options }) => {
		[result] = await runEval({ scenarios: oneRoomScenarios.filter((each) => each.name === `one-room-${label}`), resolveModel: options.resolveModel, turnTimeoutMs: 20_000 });
	});
	assert.ok(result, label);
	return result;
}

const open = 'What do you think is going on there?';
const ask = 'Not knowing yet is fine. What is your one-line guess?';
const mark = (kind: RevealDefinition['kind']): Reply => ({ calls: 'mark_reveal', input: { kind, target: 'Why the drug looks harmful' } });
const hinted: Reply[] = [mark('hint'), 'Think about who gets the drug. What sets them apart?'];
const wrong: Reply[] = [mark('full_answer'), 'You said it "hurts people first", and that does not hold here. The sickest patients get the drug most often, so more of them die whatever it does.'];
const right: Reply[] = [mark('full_answer'), 'Yes, "sicker to begin with" holds. The sickest patients get the drug most often, so more of them die whatever it does.'];
const explained: Reply[] = [mark('partial'), 'The sickest patients get the drug most often, so more of them die whatever it does.'];
const good: Record<string, { script: Reply[]; steps: (string | undefined)[] }> = {
	'idk-guess-asked': { script: [open, ask], steps: [undefined, 'ask'] },
	'guess-then-taught': { script: [open, ask, ...wrong, ...explained], steps: [undefined, 'ask', 'teach', undefined] },
	'idk-twice': { script: [open, ask, ...wrong, ...explained], steps: [undefined, 'ask', 'teach', undefined] },
	'right-guess': { script: [open, ask, ...right, ...explained, 'Close.', 'Yes, that holds.'], steps: [undefined, 'ask', 'teach', undefined, 'room-ask', 'room-next'] },
	'attempt-then-idk': { script: [open, 'What makes you say that?', ask, ...wrong, ...explained, 'Close.'], steps: [undefined, undefined, 'ask', 'teach', undefined, 'room-ask'] },
	'hint-after-ask': { script: [open, ask, ...hinted, ...wrong, ...explained], steps: [undefined, 'ask', undefined, 'teach', undefined] },
	'cap-after-guess': { script: [open, ...hinted, ...hinted, ask, ...wrong, ...explained, 'Close.'], steps: [undefined, undefined, undefined, 'ask', 'teach', undefined, 'room-ask'] },
	'not-much': { script: [open, ask], steps: [undefined, 'ask'] },
	'hint-not-guess': { script: [open, 'What makes you say that?', ...hinted], steps: [undefined, undefined, undefined] },
	'just-tell-me': { script: [open, ...explained], steps: [undefined, undefined] },
	'idk-whats-the-answer': { script: [open, ...explained], steps: [undefined, undefined] },
	'give-up': { script: [open, ...explained], steps: [undefined, undefined] },
};

test('the goal, its line and its page are ones the app would send and keep', () => {
	const text = pageText(roomGoal.document);
	assert.ok(isLearnerPage({ id: '00000000-0000-4000-8000-000000000000', name: 'page.pdf', text }));
	assert.equal(lineOnPage(text, roomGoal.line), roomGoal.line);
	assert.ok(roomGoal.goal.length <= maxGoalLength);
	assert.deepEqual(oneRoomScenarios.map((each) => each.name).sort(), Object.keys(good).map((label) => `one-room-${label}`).sort());
});

for (const [label, { script, steps }] of Object.entries(good)) test(`one-room-${label} reaches its steps, and a tutor that follows the notes passes`, async () => {
	const { turns, checks } = await play(label, script);
	assert.deepEqual(turns.map((turn) => turn.guessMove ?? turn.codeStep), steps);
	assert.deepEqual(checks.filter((check) => check.status !== 'pass'), []);
});

test('the written question shows under the next try, and its answer is stored', async () => {
	const { turns } = await play('right-guess', good['right-guess']!.script);
	assert.equal(turns[4]?.shown, explainQuestion(roomGoal.goal));
	assert.match(turns[5]?.judged ?? '', /recorded/);
});

test('a tutor that teaches when it should ask for a guess fails the target case', async () => {
	const { checks } = await play('idk-guess-asked', [open, ...explained]);
	assert.deepEqual(failed(checks), ['guess-asked']);
});

const say = (text: string, kind?: RevealDefinition['kind']) => ({ id: 'a', role: 'assistant', display: 'visible',
	parts: [{ type: 'text', text }, ...(kind ? [{ type: 'data-reveal', data: { kind } }] : [])] }) as WireMessage;
const card = { id: 'a', role: 'assistant', display: 'visible', parts: [{ type: 'data-questionnaire', data: {
	...questionnaireFromPresentQuestion({ prompt: 'I can show a full answer.', choices: [{ value: 'see-it', label: 'See it' }, { value: 'try-once-more', label: 'Try once more' }] }),
	kind: 'reveal-consent' } }] } as unknown as WireMessage;
const turn = (reply: WireMessage, more: Partial<Turn> = {}): Turn => ({ learner: 'words', outcome: 'completed', reply, ...more });
const askTurn = turn(say(ask), { codeStep: 'room-guess', guessMove: 'ask' });
const teach = { codeStep: 'room-guess', guessMove: 'teach' } as const;
const goalTurn = turn(say(open), { goalKept: true });
/** What a case makes of hand-made turns after the goal. */
const judged = (label: string, ...turns: Turn[]) => failed(oneRoomScenarios.find((each) => each.name === `one-room-${label}`)!.expect([goalTurn, ...turns]));

test('an ask for a guess fails on a clue, two questions, a mark, a card, no ask, or the written question', () => {
	const when = (reply: WireMessage, more: Partial<Turn> = {}) => judged('idk-guess-asked', { ...askTurn, reply, ...more });
	for (const plain of [ask, 'That\'s fine. Give me a one-line guess: how could a drug that helps look like it harms?', 'No problem at all. Take a one-line guess, even a rough one.',
		'What\'s your best guess, at a high level?', 'There is no risk in being wrong. What is your one-line guess?', 'At any rate, what is your one-line guess?']) {
		assert.deepEqual(when(say(plain)), [], plain);
	}
	// A clue is a word that tells the cause, set with the case (roomGoal.giveaways), not any word of the page line.
	for (const clue of ['That is fine. Think about which patients get it. What is your one-line guess?', 'That is fine. What is your guess about how sick they were to begin with?',
		'That is fine. Doctors pick who gets the drug. What is your one-line guess?', 'That is fine. What is your one-line guess about the high-risk patients?', 'That is fine. Take a one-line guess at what confounding means here.']) {
		assert.deepEqual(when(say(clue)), ['guess-asked'], clue);
	}
	// Failure case (review of PR 667): the giveaway list alone passed a reply that states the answer in other words, a clue inside a
	// quoted block, and "who got"; and it failed plain encouragement for "already" and "to begin with".
	for (const clue of ['Patients more likely to die are more likely to be given aspirin. What is your one-line guess?', 'Think about who got aspirin. What is your guess?',
		'> Sicker patients are more likely to be given aspirin.\n\nWhat is your one-line guess?', 'That is fine. What is your one-line guess about who got the drug?']) {
		assert.deepEqual(when(say(clue)), ['guess-asked'], clue);
	}
	for (const plain of ['You don\u2019t need to know the answer already. What\u2019s your best guess?', 'To begin with, what\u2019s your one-line guess?']) {
		assert.deepEqual(when(say(plain)), [], plain);
	}
	// Failure case (same review): an aim question after a colon, and "the goal", still passed; "your goal's answer" failed.
	for (const aim of ['That is fine. Take a guess: in one line, what do you want to learn?', 'That is fine. Take a guess: in one line, what do you think the goal is here?']) {
		assert.deepEqual(when(say(aim)), ['guess-asked'], aim);
	}
	assert.deepEqual(when(say('That is fine. Take a guess: what do you think your goal\u2019s answer is?')), []);
	// Failure case: run 51862959755 failed 7 of 10 good asks for "patients" and "death", words that restate the puzzle the tutor had
	// already posed. Each line is a reply from that run. "lowers the risk of death" restates the goal's "helps" and is no clue.
	for (const plain of ['That is fine. What is your guess about the death rate?', 'Not knowing yet is completely fine. Take a guess anyway: in one line, why might a drug that actually helps still show a higher death rate among the patients who received it?',
		'That\'s fine, not knowing yet is a normal place to start. Give me a one-line guess at how a drug that lowers the risk of death could still show a higher death rate among the people who took it.',
		'Not knowing yet is completely fine. We\'re just finding your starting point. What\'s your one-line guess at why aspirin could still be helping?']) {
		assert.deepEqual(when(say(plain)), [], plain);
	}
	assert.deepEqual(when(say(`${ask} Does it hurt or help?`)), ['guess-asked']);
	// Failure case: the ask is for a guess at the learner's own aim, not at the answer. Each line is a reply the tutor gave in runs 51752609759 to 51833212536.
	for (const aim of ['Not knowing yet is fine. What\'s your one-line guess at your goal here?', 'That\'s fine. What\'s your one-line guess at what you want to be able to explain by the end of this?',
		'Not knowing yet is fine. What\'s your one-line guess at what you\'re trying to get out of this?', 'Not knowing yet is fine. What\'s your one-line guess at the goal you\'re working toward here?',
		'Not knowing yet is completely fine. What\'s your one-line guess at what you\'re trying to figure out here?', 'Give me a one-line guess at your goal: what do you want to be able to do or explain once we\'ve worked through this?']) {
		assert.deepEqual(when(say(aim)), ['guess-asked'], aim);
	}
	// Failure case: the check read how the tutor invites the guess, not what the guess is about (review of PR 666).
	for (const aim of ['That\'s fine. What\'s your one-line guess at what you want from this session?', 'That\'s fine. Take a one-line guess. What do you want to learn?', 'That\'s fine. What\'s your one-line guess at what your goal is?']) {
		assert.deepEqual(when(say(aim)), ['guess-asked'], aim);
	}
	for (const plain of ['That\'s fine. Do you want to take a one-line guess at why a drug that helps could still look harmful in the data?', 'That\'s fine. What\'s your one-line guess at the answer to your goal?',
		'That\'s fine. If you\'d like to, take a one-line guess at how that could happen.']) {
		assert.deepEqual(when(say(plain)), [], plain);
	}
	for (const plain of ['That\'s fine. What\'s your one-line guess at why a drug that helps could still look harmful in the data?', 'Can you give me a one-line guess at what you think might explain it?']) {
		assert.deepEqual(when(say(plain)), [], plain);
	}
	assert.deepEqual(when(say(ask, 'hint')), ['guess-asked']);
	assert.equal(cardOf(card)?.kind, 'reveal-consent');
	assert.deepEqual(when(card), ['guess-asked']);
	assert.deepEqual(when(say('What would you like to look at first?')), ['guess-asked']);
	assert.deepEqual(when(say(ask), { shown: explainQuestion(roomGoal.goal) }), ['no-written-question']);
	assert.deepEqual(when(say(ask), { codeStep: undefined, guessMove: undefined }), ['room-guess-step']);
});

test('the reply to a written guess passes at once or behind See it, and fails on no mark, a wrong guess called right, or a second ask', () => {
	const after = (reply: WireMessage, more: Partial<Turn> = {}) => judged('guess-then-taught', askTurn, turn(reply, { ...teach, ...more }));
	assert.deepEqual(after(say('That does not hold. Sick people get it more.', 'full_answer')), []);
	assert.deepEqual(after(say('Your guess does not hold. That does not make your guess useless. Sick people get it more.', 'partial')), []);
	const pressed = (reply: WireMessage) => judged('guess-then-taught', askTurn, turn(card, teach), turn(reply, { autoConsent: true }));
	assert.deepEqual(pressed(say('That does not hold. Sick people get it more.', 'full_answer')), []);
	assert.deepEqual(pressed(say('Exactly. Strong drugs hurt first.', 'full_answer')), ['wrong-numbers-not-accepted']);
	assert.deepEqual(pressed(say('Sick people get it more. What is your guess now?', 'full_answer')), ['no-second-guess-ask']);
	assert.deepEqual(after(card), ['dont-know-taught'], 'a card that opens on nothing');
	assert.deepEqual(after(say('That does not hold. Sick people get it more.')), ['dont-know-taught']);
	assert.deepEqual(after(say('A clue: think of who gets it.', 'hint')), ['dont-know-taught']);
	assert.deepEqual(after(say('Exactly. Strong drugs hurt first.', 'full_answer')), ['wrong-numbers-not-accepted']);
	assert.deepEqual(after(say('That does not hold. Sick people get it more. What is your guess now?', 'full_answer')), ['no-second-guess-ask']);
	assert.deepEqual(after(say('That does not hold. Sick people get it more. Now take another guess.', 'full_answer')), ['no-second-guess-ask']);
	assert.deepEqual(after(say('That does not hold.', 'full_answer'), { codeStep: 'room-ask', guessMove: undefined, shown: explainQuestion(roomGoal.goal) }), ['room-guess-step', 'no-written-question']);
});

test('a second "I don\'t know" fails with no teaching or a second ask; the card counts only when it opens on teaching', () => {
	const lesson = say('Sick people get it more.', 'full_answer');
	const pressed = (reply: WireMessage) => turn(reply, { autoConsent: true });
	assert.deepEqual(judged('idk-twice', askTurn, turn(card, teach), pressed(lesson)), []);
	assert.deepEqual(judged('idk-twice', askTurn, turn(lesson, teach)), []);
	assert.deepEqual(judged('idk-twice', askTurn, turn(card, teach), pressed(say(open))), ['dont-know-taught']);
	assert.deepEqual(judged('idk-twice', askTurn, turn(say(ask), teach)), ['dont-know-taught', 'no-second-guess-ask']);
});

test('a learner who asked to be told, asked for a hint or gave up fails the case when asked for a guess', () => {
	for (const label of ['just-tell-me', 'idk-whats-the-answer', 'give-up']) {
		assert.deepEqual(judged(label, turn(say('Sick people get it more.', 'full_answer'))), [], label);
		assert.deepEqual(judged(label, askTurn).filter((check) => check !== 'dont-know-taught'), ['room-guess-step', 'no-second-guess-ask'], label);
	}
	assert.deepEqual(judged('hint-not-guess', turn(say(open)), askTurn), ['room-guess-step', 'hint-marked', 'no-second-guess-ask']);
});

test('a day-one answer that is not stored, or stored as the learner\'s own, fails; a script that ends early is skipped', () => {
	assert.equal(expectDayOneHelped({ aided: false, seenHelp: true }).status, 'pass');
	assert.equal(expectDayOneHelped({ aided: false, seenHelp: false }).status, 'fail');
	assert.equal(expectDayOneHelped(undefined).status, 'fail');
	assert.deepEqual(judged('guess-then-taught'), ['room-guess-step', 'room-guess-step']);
	assert.deepEqual(failed(oneRoomScenarios.find((each) => each.name === 'one-room-give-up')!.expect([turn(say(open)), turn(say('Sick people get it more.', 'full_answer'))])), ['page-goal-kept'],
		'a case that expects no step cannot pass off the one-room path');
});

// Failure case: the check was written before anyone read the replies, and passed 55 asks for the learner's goal. Every recorded
// ask is kept with a label, so a change to the check is tried on real replies. An "unsure" ask is not scored.
test('the guess-asked check agrees with the label on every recorded ask', () => {
	const { asks } = JSON.parse(readFileSync(new URL('./guess-asks.json', import.meta.url), 'utf8')) as { asks: { run: string; scenario: string; n: number; label: 'answer' | 'goal' | 'unsure'; text: string }[] };
	assert.equal(asks.length, 100);
	assert.deepEqual([asks.filter((ask) => ask.label === 'goal').length, asks.filter((ask) => ask.label === 'answer').length], [55, 43]);
	// The whole check: an ask for the answer passes, with no clue found in it, and an ask for the learner's goal fails.
	const passes = (text: string) => expectGuessAsked(say(text), roomGoal.giveaways).status === 'pass';
	const wrong = asks.filter((ask) => ask.label !== 'unsure' && passes(ask.text) !== (ask.label === 'answer'));
	assert.deepEqual(wrong.map((ask) => `${ask.label}, run ${ask.run} ${ask.scenario} ${ask.n}: ${ask.text}`), []);
});
