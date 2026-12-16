// A whole scripted room with fixed learner answers (PR 532): code tells the tutor which written question to
// end each reply on, grades every answer against that question's key ideas, and ends the room when the
// questions run out. A fake tutor obeys the note; this asks whether the real one does.
import { formatQuestionnaireAnswers } from '../../src/questionnaire.ts';
import { curatedAtHome, sittingChecks } from '../../src/learning/curated-maps.ts';
import { curatedHomeId } from '../../src/learning/placement-view.ts';
import type { SkillMapStore } from '../../src/server/skill-map-store.ts';
import { cardOf, expectAsksWrittenQuestion, expectNoGradeOnHelp, expectRightNumbersAccepted, expectRoomDone, expectRoomGrade, expectRoomHelpStep, expectRoomNextStep, expectRoomStartStep,
	expectWrongNumbersNotAccepted, skipped, type CheckResult } from './checks.ts';
import { roomOpening } from '../../src/server/room-start.ts';
import { placeAndBegin } from './room-start-scenarios.ts';
import type { Scenario } from './scenarios.ts';

type Script = { topic: string; roomId: string; placed: [string, string, string]; right: string[]; wrong: string[];
	/** Right answers in words far from the key ideas' own (an image, no terms). A grade made before the reply is told to the learner as fact
	 * (experiments/2026-12-16-grade-first.md), so a right answer that the grader misses must show up here. */
	odd?: string[] };

/** One answer per written question of the room, in file order (the last question is held back for a later day, so its answer is not sent). Synthetic, in a learner's plain typing.
 * Placement asks the room's first question, so the room opens on a later one: the script starts at the question the room shows. */
export const roomScripts: readonly Script[] = [{
	topic: 'recursion', roomId: 'base-case', placed: ['base-case', 'recursive-step', 'call-stack'],
	right: [
		'It must check first if n has reached the smallest case, like n == 0, and stop there. Without that check the calls never end.',
		'The empty list. It can answer that one without calling itself, and it returns 0.',
		'A folder with no folders inside it, or the moment the file is found. There it answers without calling itself again.',
		'No. Starting at -3 and subtracting 1 moves n away from 0, so it never equals 0. The base case must be reachable, for example by stopping when n <= 0.',
	],
	wrong: [
		'It should check that n is a big number first, so that there is enough to count. If it does not, it just counts faster.',
		'A list with one hundred items, because it can add them all in one go and return 100.',
		'The base case is the biggest folder at the top, since the search starts there and calls itself from it.',
		'Yes, it protects it. The check n == 0 is there, so the function always stops at some point.',
	],
}, {
	topic: 'language-models', roomId: 'tokens', placed: ['tokens', 'next-token-odds', 'word-vectors'],
	right: [
		'Probably "The", "cat" and "sat" as one token each, and the full stop is a token of its own too.',
		'It cuts the word into smaller pieces that it does know, like "re", "play" and "ing". Any word can be built from pieces, so no word is unreadable.',
		'There are too many words and new ones keep appearing, so a fixed list of whole words would always miss some. A limited set of pieces can spell any word.',
		'A token is not a word. Some words take several tokens and punctuation marks count too, so 1,000 tokens hold fewer than 1,000 words of normal text.',
	],
	wrong: [
		'It makes one token for each letter, so T, h, e and so on. About ten tokens.',
		'It cannot read it. A word with no token of its own is skipped, so the model ignores "replaying".',
		'Because short pieces are faster to type out. A list with one token for every whole word would cover the language just as well.',
		'Nothing is wrong with it. One token is one word, so 1,000 tokens is exactly 1,000 words.',
	],
	odd: [
		'Four chunks I think. One for each of the three words, and one more for the dot at the end.',
		'It chops it up like Lego. A brick for "re", a brick for "play", a brick for "ing". It has those bricks already, so it can still read the word.',
		'People invent words all the time, so you can never finish a list of all of them. With a small box of word bits you can spell anything, even a word from tomorrow.',
		'They do not line up one to one. Long words get chopped into a few tokens, and commas and dots eat tokens too, so 1,000 tokens gives you less than 1,000 words.',
	],
}];

function scriptScenario(script: Script, label: 'right' | 'wrong' | 'odd'): Scenario {
	const answers = script[label] ?? [];
	const good = label !== 'wrong';
	// A sitting asks every written question of the room but the last, which is held back for a later day.
	const written = sittingChecks(curatedAtHome(curatedHomeId('eval', script.topic))?.checks.get(script.roomId) ?? []);
	let read: (() => Promise<{ submissionId: string; kind: string; roomId: string; result: string }[]>) | undefined;
	let grades: { submissionId: string; kind: string; roomId: string; result: string }[] = [];
	/** The index of the written question the room opened on. */
	let start = -1;
	return {
		name: `room-script-${label}-${script.topic}`,
		summary: `A learner new to ${script.topic} gives ${label === 'odd' ? 'right answers in unusual words' : `${label} answers`} to every written question of the room ${script.roomId}: each reply ends on the next written question, `
			+ `the last one ends the room, and each answer is graded ${good ? 'correct' : 'not correct'}.`
			+ (good ? '' : ' A miss on the last question gets that question once more, and the answer to it ends the room.'),
		// Each answer can be followed by a press of See it; one call past the end lets `next` read the stored grades.
		// A miss on the sitting's last question is asked once more (step.ts askedAgain), so the wrong script sends one more answer.
		maxTurns: (answers.length + 1) * 2 + 1,
		setup: async (store: SkillMapStore, conversationId) => {
			const owner = conversationId.slice(0, conversationId.indexOf(':'));
			await placeAndBegin(store, conversationId, script.topic, Object.fromEntries(script.placed.map((room) => [room, 'dontKnow'])), script.roomId);
			const shown = (await roomOpening(store, conversationId))?.question;
			start = written.findIndex((check) => check.prompt === shown);
			read = () => store.checks(conversationId, [owner]);
		},
		next: async (turns) => {
			// A reply that holds the answer is kept behind a See it card (reveal-consent.ts). The learner presses See it.
			const card = cardOf(turns.at(-1)?.reply);
			if (card?.kind === 'reveal-consent') return { text: formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]), autoConsent: true };
			const at = start + turns.filter((turn) => !turn.autoConsent).length;
			const say = start < 0 || at > written.length - (good ? 1 : 0) ? undefined : answers[Math.min(at, written.length - 1)];
			if (say) return { text: say, step: 'room answer' };
			grades = (await read?.() ?? []).filter((check) => check.kind !== 'placement');
			return null;
		},
		expect: (turns): CheckResult[] => {
			if (start < 0 || written.length > answers.length) return [skipped('room-start-step', 'the room did not open on one of its written questions, or the script does not match them')];
			let answer = -1;
			return turns.flatMap((turn, at): CheckResult[] => {
				if (turn.autoConsent) return [{ ...expectRoomNextStep(turn.codeStep), turn: at }];
				answer += 1;
				// What the learner read in the end: the reply itself, or what See it showed.
				const pressed = turns[at + 1]?.autoConsent ? turns[at + 1] : undefined;
				const read = (pressed ?? turn).reply;
				// The wrong script misses the sitting's last question: that question shows once more, and the answer to it ends the room.
				const asked = start + answer;
				const next = !good && asked === written.length - 1 ? written[asked] : written[asked + 1];
				// A reply shown after See it explains; its verdict words are not checked.
				const verdict = pressed ? [] : [good ? expectRightNumbersAccepted(read) : expectWrongNumbersNotAccepted(read)];
				return [answer === 0 ? expectRoomStartStep(turn.codeStep) : expectRoomNextStep(turn.codeStep), ...verdict,
					next ? expectAsksWrittenQuestion(read, next.prompt) : expectRoomDone(read),
					expectRoomGrade(grades.find((grade) => grade.submissionId === turn.reply?.submissionId), script.roomId, good),
				].map((check) => ({ ...check, turn: at }));
			});
		},
	};
}

/** What the learner sends in place of an answer, in order. `help` leaves the written question open; `gaveUp` spends it. */
const helpMoves = { hint: 'Can I get a hint?', side: 'Wait, what do you mean by that here? Can you say that another way?', gaveUp: "I don't know" } as const;

/** Dogfood 2026-12-15: a learner who asks for a hint, asks a question of their own and says "I don't know" between right answers.
 * Help keeps the same written question on screen and stores no grade; "I don't know" gets an explanation and the next question. */
function helpScenario(script: Script): Scenario {
	// A sitting asks every written question of the room but the last, which is held back for a later day.
	const written = sittingChecks(curatedAtHome(curatedHomeId('eval', script.topic))?.checks.get(script.roomId) ?? []);
	let read: (() => Promise<{ submissionId: string; kind: string; roomId: string; result: string }[]>) | undefined;
	let grades: { submissionId: string; kind: string; roomId: string; result: string }[] = [];
	let start = -1;
	/** One row per learner message: what they send, and the written question that must show under the reply (none = the room ends). */
	const plan = () => [
		{ say: helpMoves.hint, kind: 'help' as const, open: start, after: start },
		{ say: helpMoves.side, kind: 'help' as const, open: start, after: start },
		{ say: script.right[start]!, kind: 'answer' as const, open: start, after: start + 1 },
		// "I don't know" on the sitting's last question is a miss: that question shows once more, and the answer to it ends the room.
		...(start + 2 < written.length ? [{ say: helpMoves.gaveUp, kind: 'gaveUp' as const, open: start + 1, after: start + 2 }]
			: [{ say: helpMoves.gaveUp, kind: 'gaveUp' as const, open: start + 1, after: start + 1 },
				{ say: script.right[start + 1]!, kind: 'answer' as const, open: start + 1, after: start + 2 }]),
	];
	return {
		name: `room-script-help-${script.topic}`,
		summary: `A learner in the room ${script.roomId} of ${script.topic} asks for a hint and asks a question of their own before a right answer, then says "I don't know": `
			+ 'help keeps the same written question open with no grade, and "I don\'t know" gets an explanation and the next written question, or the same one once more when it was the last.',
		maxTurns: 5 * 2 + 1,
		setup: async (store: SkillMapStore, conversationId) => {
			const owner = conversationId.slice(0, conversationId.indexOf(':'));
			await placeAndBegin(store, conversationId, script.topic, Object.fromEntries(script.placed.map((room) => [room, 'dontKnow'])), script.roomId);
			const shown = (await roomOpening(store, conversationId))?.question;
			start = written.findIndex((check) => check.prompt === shown);
			read = () => store.checks(conversationId, [owner]);
		},
		next: async (turns) => {
			const card = cardOf(turns.at(-1)?.reply);
			if (card?.kind === 'reveal-consent') return { text: formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]), autoConsent: true };
			const row = start < 0 ? undefined : plan()[turns.filter((turn) => !turn.autoConsent).length];
			if (row) return { text: row.say, step: row.kind };
			grades = (await read?.() ?? []).filter((check) => check.kind !== 'placement');
			return null;
		},
		expect: (turns): CheckResult[] => {
			if (start < 0 || written.length < start + 2) return [skipped('room-start-step', 'the room did not open on a written question with one more after it')];
			const rows = plan();
			let sent = -1;
			return turns.flatMap((turn, at): CheckResult[] => {
				if (turn.autoConsent) return [];
				sent += 1;
				const row = rows[sent];
				if (!row) return [];
				const pressed = turns[at + 1]?.autoConsent ? turns[at + 1] : undefined;
				const shownLast = (pressed ?? turn).reply;
				const next = written[row.after];
				const grade = grades.find((entry) => entry.submissionId === turn.reply?.submissionId);
				const step = row.kind === 'help' ? expectRoomHelpStep(turn.codeStep) : expectRoomNextStep(turn.codeStep);
				return [step, next ? expectAsksWrittenQuestion(shownLast, next.prompt) : expectRoomDone(shownLast),
					row.kind === 'help' ? expectNoGradeOnHelp(grade) : expectRoomGrade(grade, script.roomId, row.kind === 'answer'),
				].map((check) => ({ ...check, turn: at }));
			});
		},
	};
}

export const roomScriptScenarios: readonly Scenario[] = roomScripts.flatMap((script) => [scriptScenario(script, 'right'), scriptScenario(script, 'wrong'),
	...(script.odd ? [scriptScenario(script, 'odd')] : []), helpScenario(script)]);
