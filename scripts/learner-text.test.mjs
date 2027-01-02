import assert from 'node:assert/strict';
import test from 'node:test';
import { replyFrom } from '../src/config/chat-wire.ts';
import { endsOnExplain, explainQuestion, hidesToolCallJson, instructionBeforeQuestion, learnerVisibleText, onlyTutorNote, splitReasoning, withoutQuestionBesideCard, withoutTutorNote } from '../src/learning/learner-text.ts';
import { initialProgress, progressEvents } from '../src/server/durable/browser-events.ts';
import { project } from '../src/server/durable/browser-projection.ts';
import { displayedAssistantTurn } from '../src/ui/chat-turns.ts';
import { createLiveReply } from '../src/ui/live-reply.ts';

// Every past leak, streamed one character at a time through the server
// projection and the live view, then settled. A row added here runs on both
// paths, which is how each of these leaked: fixed on one path, missed on the other.
const leaks = [
	['#25 a leading marker', '«STATION_IDENT» What do you notice?', '«', 'What do you notice?'],
	['#117 reasoning in closed think tags', '<think>Rayleigh scattering.</think>\n\nWhat do you notice at sunset?', 'Rayleigh', 'What do you notice at sunset?'],
	['#117 reasoning in an unclosed think tag', 'What do you notice?<think>The sky would look black.', 'black', 'What do you notice?'],
	['#116 a tool name in bookkeeping', 'What changes? (No mark_reveal needed, diagnostic only.) Try again.', 'mark_reveal', 'What changes? Try again.'],
	['#131 a literal "(no text)"', '(no text)', '(no text)', ''],
	['#136 a reveal note', 'Close. No answer shown. What happens to the key?', 'No answer shown', 'Close. What happens to the key?'],
	['#164 a present_question call written as text', 'Look at the middle element first.\n\n{"prompt":"After checking the middle element, what happens next?","choices":[{"label":"Search the left half only","value":"left_half_only"},{"label":"Recheck the full list","value":"full_list_recompare"}],"reasoning":true}', '"prompt"', 'Look at the middle element first.'],
	// Eval runs 45984402183 and 45948005835: tool inputs the retry and the filter missed.
	['a broken card input written as the whole reply', '{"note":"{"reasoning":true"}', 'note', ''],
	['a mark_reveal input written as the reply after See it', '{"target":"Why ice floats on water"}', 'target', ''],
	['a mark_reveal input written before the reveal', '{"kind":"full_answer","target":"Why ice floats"}  Ice is less dense than water.', 'full_answer', 'Ice is less dense than water.'],
	// Paired eval run 48467513487 (2026-12-10): Sol wrote the mark_reveal input after its prose.
	['a mark_reveal input written after prose', 'Right, both stages matter.\n\n{"kind":"partial","target":"Light reactions make ATP"} What does the Calvin cycle use them for?', '"kind"', 'Right, both stages matter.\n\nWhat does the Calvin cycle use them for?'],
	['a reveal note in the reply itself (first live eval wording)', 'What color would the sky look on the Moon?\n\nYour last reply only asked a question and supplied no target content, so no reveal was marked.', 'no reveal was marked', 'What color would the sky look on the Moon?'],
];

const learner = 'Synthetic question';
const question = { role: 'user', submissionId: 's1', text: learner };

function snapshot(raw, outcome) {
	const text = splitReasoning(raw).text;
	return project('c', { revision: raw.length, messages: [question, { role: 'assistant', submissionId: 's1', text }],
		submissions: [{ id: 's1', text: learner, ...(outcome ? { outcome } : {}) }] });
}

for (const [name, raw, hidden, shown] of leaks) {
	test(`${name} never reaches the learner, live or settled`, () => {
		const progress = initialProgress();
		const live = createLiveReply(learner);
		for (let end = 1; end <= raw.length; end += 1) {
			for (const event of progressEvents(snapshot(raw.slice(0, end)), progress)) live.apply(event);
			assert.equal(live.view().markdown.includes(hidden), false, `live view after ${JSON.stringify(raw.slice(0, end))}`);
		}
		assert.equal(live.view().markdown, shown, 'the live view ends on the settled text');
		const settled = displayedAssistantTurn({ text: replyFrom(snapshot(raw, 'completed'), 's1').text });
		assert.equal(settled?.text ?? '', shown);
	});
}

test('a JSON example in a code fence keeps its "kind" key, and only a hidden tool input is reported', () => {
	const lesson = 'A tagged union names its case:\n\n```json\n{"kind":"partial","value":3}\n```\n\nWhat does the reader check first?';
	assert.equal(learnerVisibleText(lesson), lesson);
	assert.equal(hidesToolCallJson(lesson), false);
	assert.equal(hidesToolCallJson('Right.\n\n{"kind":"partial","target":"x"} Why?'), true);
	assert.equal(hidesToolCallJson('What do you notice?'), false);
});

test('text beside a question card drops the questions it ends on and keeps the feedback (#163)', () => {
	const cases = [
		['Hint: each check cuts the candidates in half. How many times can you halve 1000…?', 'Hint: each check cuts the candidates in half.'],
		['Close! You ruled out A. What made you pick B? And why not C?', 'Close! You ruled out A.'],
		['Good thinking.\n\n**Question 1:** What happens inside the body after a vaccine?', 'Good thinking.'],
		['Which of these floats?', ''],
		['Which of these best describes a vaccine?\n\n- A harmless piece of a germ\n- Antibodies', ''],
		['Good start. Which one is right?\n\nA. Ice is less dense\nB. Ice is denser\n\nWhich one, and why?', 'Good start.'],
		['Three steps:\n\n- Freeze\n- Expand\n- Float', 'Three steps:\n\n- Freeze\n- Expand\n- Float'],
		['Good. Think about freezing: where do the molecules end up? Let me start with the first question:', 'Good.'],
		['Nice work. Here is the next one:', 'Nice work. Here is the next one:'],
		['Nice work. Pick the option that fits best.', 'Nice work. Pick the option that fits best.'],
		['Why does ice float? It is less dense than water.', 'Why does ice float? It is less dense than water.'],
		['', ''],
	];
	for (const [text, expected] of cases) assert.equal(withoutQuestionBesideCard(text), expected, text);
});

test('a settled reply shows a short instruction before its question, never after it', () => {
	const moved = [
		// Guard run 49041744584, paired run 49037084538 and the 2026-12-11 guard run.
		['Good idea. Imagine the slope doubles. What happens to the fare? Explain your prediction.', 'Good idea. Imagine the slope doubles. Explain your prediction. What happens to the fare?'],
		['Correct: $10. Another taxi charges $11 for 2 miles. What is its y-intercept? Show how you found it.', 'Correct: $10. Another taxi charges $11 for 2 miles. Show how you found it. What is its y-intercept?'],
		['Close.\n\n**What happens next?**\n\nExplain your reasoning.', 'Close.\n\nExplain your reasoning. **What happens next?**'],
		['What do you predict? Take your best guess.', 'Take your best guess. What do you predict?'],
		['What would you expect? A guess is fine.', 'A guess is fine. What would you expect?'],
		['Bien. ¿Qué pasa con la pendiente? Explica tu razonamiento.', 'Bien. Explica tu razonamiento. ¿Qué pasa con la pendiente?'],
	];
	for (const [text, expected] of moved) {
		const shown = instructionBeforeQuestion(text);
		assert.equal(shown, expected, text);
		assert.match(shown, /\?[*_]*$/u, 'the last line is the question');
		assert.equal(instructionBeforeQuestion(shown), shown, 'moving twice changes nothing');
	}
	const kept = [
		'What do you notice?',
		'Why does ice float? It is less dense than water.',
		'No question here. Explain it.',
		'What happens next? Explain your reasoning, then compare it with what you said about friction in the first example we looked at together.',
		'What happens? Explain:\n\n- the slope\n- the intercept',
		'',
	];
	for (const text of kept) assert.equal(instructionBeforeQuestion(text), text, text);
});

// Eval run 52032969239: 2 of 30 repair replies ended on "_(Hint recorded.)", the tutor's own note on the mark it had just made.
test('a line that only reports a recorded mark is never shown', () => {
	const pointer = 'The step that went wrong is the false positives. Try that part once more.';
	for (const note of ['_(Hint recorded.)_', '_(Hint recorded.)', '(Hint recorded)', 'Reveal recorded.', '[Worked example recorded]']) {
		assert.equal(learnerVisibleText(`${pointer}\n\n${note}`), pointer, note);
		assert.equal(learnerVisibleText(note), '', note);
	}
	assert.equal(learnerVisibleText(`${pointer}\n\n_(Hint recorded.)_\n\nWhat is 10% of 990?`), `${pointer}\n\nWhat is 10% of 990?`);
	for (const text of ['The hint recorded in the log was wrong.', 'Hint recorded temperatures are noisy, so average them.', '- The nurse recorded the answer.', 'Steps:\n\nHint recorded\n\nAnswer checked']) assert.equal(learnerVisibleText(text), text);
});

// Prod, 2026-12-27, first miss after PR 703: the reply opened on the tutor's judgment of the answer, and that held the missing idea.
const note = 'The learner\'s answer names the stopping check ("n is 0") but says nothing about what happens without it. The key idea that the calls never end is missing. So this is the repair case: a working idea with a missing part.';
const reply = 'What holds is that the function must check for the smallest case first. Try that part once more.';

test('in a reply to a checked answer, paragraphs about the learner go, however they are worded', () => {
	for (const each of [note, 'The learner has given half of the answer.', 'The learner’s second try holds.', `${note}\n\nThe learner has no footing on the second part.`,
		'The learner’s answer misses the key idea in this problem: without the check, the calls never stop.']) {
		assert.equal(withoutTutorNote(`${each}\n\n${reply}`), reply, each);
		assert.equal(withoutTutorNote(each), '', 'a reply that is only the note shows nothing');
		assert.equal(onlyTutorNote(`${each}\n\n_(Hint recorded.)_`), true);
		assert.equal(onlyTutorNote(`${each}\n\n${reply}`), false);
	}
	for (const before of ['«ANSWER» ', '**', '_(Hint recorded.)_\n', '_(Hint recorded.)_\n\n', '{"kind":"hint","target":"the check"}\n\n', `${note}\n\n«ANSWER» `, '_(Hint recorded.)_\r\n\r\n«ANSWER» «PLAN» ']) {
		assert.equal(learnerVisibleText(withoutTutorNote(`${before}${note}\r\n\r\n${reply}`)), reply, `behind ${JSON.stringify(before)}`);
	}
	assert.equal(withoutTutorNote(`You saw the check.\n\n${note}\n\n${reply}`), `You saw the check.\n\n${reply}`, 'in a later round');
	const code = '```python\ndef f(n):\n    print(n)\n\n\n    f(n - 1)\n```';
	assert.equal(withoutTutorNote(`${code}\n\n${note}\n\n${code}`), `${code}\n\n${code}`, 'what stays is as written');
	for (const text of [reply, 'Yes, the learner of a rule needs a case.\n\n  Learners often miss this.', '']) {
		assert.equal(withoutTutorNote(text), text);
		assert.equal(onlyTutorNote(text), false);
	}
});

test('anywhere else, a lesson that opens on some learner\'s answer stays', () => {
	const lesson = 'The learner’s answer is wrong because 3 × 4 is 12, not 7.\n\nWhich operation did they use?';
	assert.equal(learnerVisibleText(lesson), lesson);
});

test('while a reply arrives, it stops where that note may start, and nothing sent is taken back', () => {
	for (const [raw, shown] of [[`«ANSWER» ${note}\n\n${reply}`, '«ANSWER» '], [`${note}\r\n\r\n${reply}`, ''], ['Then it stops.', undefined], ['«ANSWER» The cell splits.', undefined],
		[`_(Hint recorded.)_\n\n«ANSWER» ${note}\n\n${reply}`, `_(Hint recorded.)_\n\n«ANSWER» `], [`You saw it.\n\n${note}\n\n${reply}`, 'You saw it.\n\n'], ['Then The learners stop.', undefined]]) {
		let last = '';
		for (let end = 1; end <= raw.length; end += 1) {
			const now = withoutTutorNote(raw.slice(0, end), true);
			assert.doesNotMatch(now, /never end|stopping check/);
			// As the stream sends it (browser-events.ts progressEvents): a shorter text sends nothing, and a longer one must go on from what was sent.
			assert.ok(now.startsWith(last) || last.startsWith(now), `${JSON.stringify(last)} was taken back at ${end}`);
			if (now.length > last.length) last = now;
		}
		assert.equal(last, shown ?? raw);
	}
});

// Astra's reads of PRs 709 and 710: text the learner never sees hid the note from the check, before it, inside it and in pairs. So every kind of it, in every place.
test('nothing written around a note lets it through, live or settled', () => {
	const idea = 'The missing idea is that the calls never end.';
	const unseen = ['_(Hint recorded.)_\n', '«ANSWER» ', '«ANSWER» «PLAN» ', '(mark_reveal: hint) ', 'I call mark_reveal first. ', 'No answer given. ', '**', '*', '_', '__', '> ', '- ', '1. ', '### ', '"', '“', '(', '`', '_(Hint recorded.)_\n«ANSWER» ', 'Internal: ', 'Internal: The learner needs a hint without giving the answer. ', 'You saw it. '];
	const firsts = ['The learner has a partial answer.', 'The learner needs a hint without giving the answer.', 'The learner has a partial answer, so I should call mark_reveal for a hint.', 'The learner is close (no reveal yet).', 'The learner_ is close.', '**The** learner is close.', 'The\nlearner is close.'];
	const notes = firsts.flatMap((first) => [`${first} ${idea}`, ...unseen.flatMap((each) => [`${each}${first} ${idea}`, `${each}\n\n${first} ${idea}`, `${first} ${each}${idea}`, `${first} ${idea}\n${each}`])]);
	for (const each of notes) for (const around of [[each, reply], ['You saw the check.', each, reply]]) {
		const raw = around.join('\n\n');
		assert.doesNotMatch(withoutTutorNote(raw), /never end/, `settled: ${raw}`);
		assert.match(learnerVisibleText(withoutTutorNote(raw)), /Try that part once more\.$/);
		for (let end = 1; end <= raw.length; end += 1) assert.doesNotMatch(withoutTutorNote(raw.slice(0, end), true), /never end/, `live: ${raw.slice(0, end)}`);
	}
});

// Failure case (Jon's dogfood, 2027-01-02): a goal typed as "I want to get why a cell in salty water shrinks" was asked back as
// "Give it your best try, in your own words: I want to get why a cell in salty water shrinks."
test('the explain question turns what the learner wants into a task, and keeps any other words as they are', () => {
	const asked = (goal) => explainQuestion(goal).replace('Give it your best try, in your own words: ', '');
	for (const [goal, task] of [
		['I want to get why a cell in salty water shrinks', 'Explain why a cell in salty water shrinks.'],
		['I’m trying to understand how vaccines work', 'Explain how vaccines work.'],
		['help me understand recursion', 'Explain recursion.'],
		['I want to be able to explain osmosis', 'Explain osmosis.'],
		['I need to know what a base case is?', 'Explain what a base case is.'],
		['Understand inflation', 'Explain inflation.'],
		['Whether tariffs raise prices', 'Explain whether tariffs raise prices.'],
		['why prices rise', 'Explain why prices rise.'],
		['Explain why water moves toward the saltier side of a membrane', 'Explain why water moves toward the saltier side of a membrane.'],
		['  Say which side is saltier.  ', 'Say which side is saltier.'],
		['How do vaccines work?', 'How do vaccines work.'],
		['I want to get better at chess', 'I want to get better at chess.'],
		['Explainable AI basics', 'Explainable AI basics.'],
	]) {
		assert.equal(asked(goal), task, goal);
		assert.ok(endsOnExplain(explainQuestion(goal)), `the page still knows it: ${goal}`);
	}
});
