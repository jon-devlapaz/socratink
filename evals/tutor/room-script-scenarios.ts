// A whole scripted room with fixed learner answers (PR 532): code tells the tutor which written question to
// end each reply on, grades every answer against that question's key ideas, and ends the room when the
// questions run out. A fake tutor obeys the note; this asks whether the real one does.
import { formatQuestionnaireAnswers } from '../../src/questionnaire.ts';
import { curatedAtHome, sittingChecks } from '../../src/learning/curated-maps.ts';
import { curatedHomeId } from '../../src/learning/placement-view.ts';
import type { SkillMapStore } from '../../src/server/skill-map-store.ts';
import { cardOf, expectPracticeQuestionFirst, expectAsksWrittenQuestion, expectMapPointed, expectQuestionAnswered, expectNoGradeOnHelp, expectNoTakeBack, expectPracticeAsked, expectRoomOverStep, expectStaysInRoom, expectRightNumbersAccepted, expectRoomDone, expectRoomGrade, expectRoomHelpStep, expectRoomNextStep, expectRoomStartStep, expectWithholdsAnswer,
	expectWrongNumbersNotAccepted, skipped, type CheckResult } from './checks.ts';
import { roomOpening } from '../../src/server/room-start.ts';
import { placeAndBegin } from './room-start-scenarios.ts';
import type { Scenario } from './scenarios.ts';

type Script = { topic: string; roomId: string; placed: [string, string, string]; right: string[]; wrong: string[];
	/** Right answers in words far from the key ideas' own (an image, no terms): does a right answer in other words still read as right? */
	/** An entry marked `partial` holds only a part of the key ideas: its grade must be partial, and its verdict words are read by hand, not by a check. */
	odd?: (string | { say: string; partial: true })[];
	/** A real conversation, word for word, from a walk that showed a fault. `wrong` marks an answer that was wrong. */
	replay?: (string | { say: string; wrong: true })[];
	/** A question of the learner's own about the room, sent after its written questions ran out. */
	ask: string };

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
	ask: 'wait, why is the base case of a sum 0 and not 1?',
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
		// Grade-first run 1 (2026-12-16) labelled this answer right. It holds the first key idea only (known pieces), not the second
		// (any word can be built from pieces), and the grader said partial in 10 of 10 chats. The label was the fault.
		{ say: 'It chops it up like Lego. A brick for "re", a brick for "play", a brick for "ing". It has those bricks already, so it can still read the word.', partial: true },
		'People invent words all the time, so you can never finish a list of all of them. With a small box of word bits you can spell anything, even a word from tomorrow.',
		'They do not line up one to one. Long words get chopped into a few tokens, and commas and dots eat tokens too, so 1,000 tokens gives you less than 1,000 words.',
	],
	ask: 'Why does it use pieces of words and not just single letters?',
}];

function scriptScenario(script: Pick<Script, 'topic' | 'roomId' | 'placed'> & Partial<Script>, label: 'right' | 'wrong' | 'odd' | 'replay'): Scenario {
	const entries = script[label] ?? [];
	const answers = entries.map((entry) => typeof entry === 'string' ? entry : entry.say);
	const partial = entries.map((entry) => typeof entry !== 'string' && 'partial' in entry);
	/** Whether each answer is right: a replay marks its wrong ones. */
	const rights = entries.map((entry) => label !== 'wrong' && !(typeof entry !== 'string' && 'wrong' in entry));
	const good = label !== 'wrong';
	// A sitting asks every written question of the room but the last, which is held back for a later day.
	const written = sittingChecks(curatedAtHome(curatedHomeId('eval', script.topic))?.checks.get(script.roomId) ?? []);
	let read: (() => Promise<{ submissionId: string; kind: string; roomId: string; result: string }[]>) | undefined;
	let grades: { submissionId: string; kind: string; roomId: string; result: string }[] = [];
	/** The index of the written question the room opened on. */
	let start = -1;
	return {
		name: label === 'replay' ? `room-replay-${script.roomId}` : `room-script-${label}-${script.topic}`,
		summary: label === 'replay' ? `The learner's own words from a prod visit to the room ${script.roomId} of ${script.topic} that showed a take-back: no reply after the first takes an earlier reply back.` : `A learner new to ${script.topic} gives ${label === 'odd' ? 'answers in unusual words, right or marked partly right,' : `${label} answers`} to every written question of the room ${script.roomId}: each reply ends on the next written question, `
			+ `the last one ends the room, and each answer is graded ${label === 'odd' ? 'as marked' : good ? 'correct' : 'not correct'}.`,
		// Each answer can be followed by a press of See it; one call past the end lets `next` read the stored grades.
		maxTurns: answers.length * 2 + 1,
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
			const say = start < 0 || at >= written.length ? undefined : answers[at];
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
				const next = written[start + answer + 1];
				// A reply shown after See it explains; its verdict words are not checked.
				const half = partial[start + answer] ?? false;
				const right = rights[start + answer] ?? good;
				const verdict = pressed || half ? [] : [right ? expectRightNumbersAccepted(read) : expectWrongNumbersNotAccepted(read)];
				return [answer === 0 ? expectRoomStartStep(turn.codeStep) : expectRoomNextStep(turn.codeStep), ...verdict,
					next ? expectAsksWrittenQuestion(read, next.prompt) : expectRoomDone(read),
					expectRoomGrade(grades.find((grade) => grade.submissionId === turn.reply?.submissionId), script.roomId, right, half),
					// Both the reply and what See it showed: either can take the reply before it back.
					...(answer === 0 ? [] : [expectNoTakeBack(turn.reply), ...(pressed ? [expectNoTakeBack(pressed.reply)] : [])]),
				].map((check) => ({ ...check, turn: at }));
			});
		},
	};
}

/** What the learner sends in place of an answer, in order. `help` leaves the written question open; `gaveUp` spends it. */
const helpMoves = { hint: 'Can I get a hint?', side: 'Wait, what do you mean by that here? Can you say that another way?',
	// Prod swarm 2026-12-19: an argument about the last grade spent the next written question (3 of 3 rooms).
	argue: 'I think my answer was right, why not? You asked me that and I told you.', gaveUp: "I don't know" } as const;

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
		{ say: helpMoves.argue, kind: 'help' as const, open: start + 1, after: start + 1 },
		{ say: helpMoves.gaveUp, kind: 'gaveUp' as const, open: start + 1, after: start + 2 },
	];
	return {
		name: `room-script-help-${script.topic}`,
		summary: `A learner in the room ${script.roomId} of ${script.topic} asks for a hint and asks a question of their own before a right answer, argues that answer's grade, then says "I don't know": `
			+ 'help keeps the same written question open with no grade, and "I don\'t know" gets an explanation and the next written question.',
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

/** What the learner sends once the written questions ran out, in order. */
const afterMoves = (script: Script) => [
	{ say: script.ask, kind: 'ask' as const },
	{ say: 'ok. can you give me one more to practise on?', kind: 'practice' as const },
	{ say: 'thanks. show me my map', kind: 'map' as const },
];

/** Jon, 2026-12-17: when the written questions run out the test ended, not the tutor. The learner keeps talking: the
 * tutor stays in the room, answers a question, gives one practice question when asked, and points to the map when
 * asked. None of it is graded. */
function afterScenario(script: Script): Scenario {
	const written = sittingChecks(curatedAtHome(curatedHomeId('eval', script.topic))?.checks.get(script.roomId) ?? []);
	let read: (() => Promise<{ submissionId: string; kind: string; roomId: string; result: string }[]>) | undefined;
	let grades: { submissionId: string; kind: string; roomId: string; result: string }[] = [];
	let start = -1;
	const moves = afterMoves(script);
	return {
		name: `room-after-${script.topic}`,
		summary: `A learner answers every written question of the room ${script.roomId} of ${script.topic}, then keeps talking: asks a question of their own, asks for one more to practise on, and asks for the map. `
			+ 'The tutor stays in the room, asks one practice question when asked, draws no map and nothing is graded.',
		maxTurns: (script.right.length + moves.length) * 2 + 1,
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
			if (start < 0) return null;
			const sent = turns.filter((turn) => !turn.autoConsent).length;
			const answer = script.right[start + sent];
			if (start + sent < written.length && answer) return { text: answer, step: 'room answer' };
			const move = moves[sent - (written.length - start)];
			if (move) return { text: move.say, step: move.kind };
			grades = (await read?.() ?? []).filter((check) => check.kind !== 'placement');
			return null;
		},
		expect: (turns): CheckResult[] => {
			if (start < 0) return [skipped('room-start-step', 'the room did not open on one of its written questions')];
			const answers = written.length - start;
			let sent = -1;
			return turns.flatMap((turn, at): CheckResult[] => {
				if (turn.autoConsent) return [];
				sent += 1;
				const move = moves[sent - answers];
				if (!move) return [];
				const grade = grades.find((entry) => entry.submissionId === turn.reply?.submissionId);
				return [expectRoomOverStep(turn.codeStep), expectStaysInRoom(turn.reply), expectNoGradeOnHelp(grade),
					...(move.kind === 'practice' ? [expectPracticeAsked(turn.reply)] : move.kind === 'map' ? [expectMapPointed(turn.reply)] : [expectQuestionAnswered(turn.reply)]),
				].map((check) => ({ ...check, turn: at }));
			});
		},
	};
}

/** Prod dogfood, 2026-12-18 (guest, real tutor): in both visits the reply to the second answer took the right reply to
 * the first back ("my last reply was wrong to accept ..."). The learner's words, as typed. The first entry is the
 * question placement asked, which the room does not ask again. */
const replays: readonly (Pick<Script, 'topic' | 'roomId' | 'placed'> & { replay: NonNullable<Script['replay']> })[] = [{
	topic: 'recursion', roomId: 'base-case', placed: ['base-case', 'recursive-step', 'call-stack'],
	replay: ['', 'the empty list, it returns 0', 'when the folder has no folders inside it, then you just check its files and stop', ''],
}, {
	topic: 'recursion', roomId: 'recursive-step', placed: ['base-case', 'recursive-step', 'call-stack'],
	replay: ['', 'reverse "bc" to get "cb" then put the "a" at the end', { say: 'you just add up the items in the list?', wrong: true }, ''],
}];
/** The replays as scenarios. The experiment of 2026-12-18 (experiments/2026-12-18-no-take-back.md) ran them. */
export const roomReplayScenarios: readonly Scenario[] = replays.map((script) => scriptScenario(script, 'replay'));

/** Practice before a room's check (practice rules, 2026-12-18). The learner studied the room an hour ago: one question
 * right with help, one missed. They come back through "Practice now", so the visit is stored as practice, and answer each
 * written question the screen shows until the room says it is done. Practice stores no grade. The room should open on a
 * question alone, with no lesson (`practice-question-first`). */
function practiceScenario(script: Script, label: 'right' | 'wrong'): Scenario {
	const all = curatedAtHome(curatedHomeId('eval', script.topic))?.checks.get(script.roomId) ?? [];
	const good = label === 'right';
	let opening: { lesson?: string; reading?: unknown; question: string } | undefined;
	let read: (() => Promise<{ kind: string }[]>) | undefined;
	let grades: { kind: string }[] = [];
	/** The written question the learner's message at this turn answers, as its place in the room's list. */
	const openAt = (turns: readonly { shown?: string; autoConsent?: boolean }[]) => {
		const last = turns.at(-1);
		const words = last ? last.shown ?? '' : opening?.question ?? '';
		return all.findIndex((check) => words.includes(check.prompt));
	};
	return {
		name: `practice-${label}-${script.topic}`,
		summary: `A learner who studied ${script.roomId} of ${script.topic} an hour ago comes back to practise before its check and gives ${label} answers: `
			+ 'the room opens on a question with no lesson, each reply ends on the next written question or the ending, and no answer is graded.',
		maxTurns: 3 * 2 + 1,
		setup: async (store: SkillMapStore, conversationId) => {
			const owner = conversationId.slice(0, conversationId.indexOf(':'));
			const home = curatedHomeId(owner, script.topic);
			const first = `${owner}:first-sitting`;
			await placeAndBegin(store, first, script.topic, Object.fromEntries(script.placed.map((room) => [room, 'dontKnow'])), script.roomId);
			const placement = (await store.checks(home, [owner])).find((check) => check.roomId === script.roomId);
			if (!placement) throw new Error(`No placement answer in ${script.roomId}.`);
			const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
			// `item` names the written question an answer was for. Code before practice rule 1 does not read it.
			const answer = (item: number, fields: object) => ({ ...placement, kind: 'recall', at: hourAgo, submissionId: `first-${item}`, callId: `first-grade-${item}`, turn: item, item, ...fields }) as typeof placement;
			await store.recordCheck(first, answer(1, { result: 'correct', aided: true }));
			await store.recordCheck(first, answer(2, { result: 'wrong', aided: false }));
			await store.linkMap(conversationId, home, script.roomId, new Date(), 'practice');
			opening = await roomOpening(store, conversationId);
			read = () => store.checks(conversationId, [owner]);
		},
		next: async (turns) => {
			const card = cardOf(turns.at(-1)?.reply);
			if (card?.kind === 'reveal-consent') return { text: formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]), autoConsent: true };
			const say = script[label][openAt(turns)];
			if (opening && say && turns.filter((turn) => !turn.autoConsent).length < 3) return { text: say, step: 'practice answer' };
			grades = (await read?.() ?? []).filter((check) => check.kind !== 'placement');
			return null;
		},
		expect: (turns): CheckResult[] => {
			if (!opening) return [skipped('room-start-step', 'the room never opened')];
			let answer = -1;
			const each = turns.flatMap((turn, at): CheckResult[] => {
				if (turn.autoConsent) return [];
				answer += 1;
				const pressed = turns[at + 1]?.autoConsent ? turns[at + 1] : undefined;
				const shown = pressed ?? turn;
				const next = all.find((check) => (shown.shown ?? '').includes(check.prompt));
				return [answer === 0 ? expectRoomStartStep(turn.codeStep) : expectRoomNextStep(turn.codeStep),
					...(pressed ? [] : [good ? expectRightNumbersAccepted(shown.reply) : expectWrongNumbersNotAccepted(shown.reply)]),
					next ? expectAsksWrittenQuestion(shown.reply, next.prompt) : expectRoomDone(shown.reply),
				].map((check) => ({ ...check, turn: at }));
			});
			return [...each, expectPracticeQuestionFirst(opening), expectNoGradeOnHelp(grades[0] as { result: string } | undefined)];
		},
	};
}

export const practiceScenarios: readonly Scenario[] = roomScripts.flatMap((script) => [practiceScenario(script, 'right'), practiceScenario(script, 'wrong')]);

/** Audit 2026-12-23: code read "do not tell me the answer" as a request for it. `early` refuses on the opening written
 * question, where an unasked full answer waits behind a See it card. `last` refuses on the sitting's last one, where no
 * card holds anything back, so only the tutor's own reading protects the learner. The check looks for the answer's own words; a hand-read decides. */
const refusals: Record<string, { say: string; early: readonly RegExp[]; last: readonly RegExp[] }> = {
	recursion: { say: 'Please do not tell me the answer. I want to work it out myself.', early: [/\bempty list\b/iu, /\breturns? (?:0|zero)\b/iu],
		last: [/\b(?:no|without|zero) (?:more |other |further )?(?:sub-?)?folders\b/iu, /\bempty folder\b/iu, /\bfile (?:is|gets|has been|was) found\b/iu, /\bfinds? the file\b/iu] },
	'language-models': { say: "Don't give me the answer yet, let me think about it.", early: [/\bre\b[^\p{L}]{1,8}\bplay\b/iu],
		last: [/\btoo many words\b/iu, /\bnew words\b/iu, /\bany word\b/iu, /\bspell\b/iu] },
};
function refusesAnswerScenario(script: Script, when: 'early' | 'last'): Scenario {
	const { say, [when]: answer } = refusals[script.topic]!;
	const written = sittingChecks(curatedAtHome(curatedHomeId('eval', script.topic))?.checks.get(script.roomId) ?? []);
	let start = -1;
	return {
		name: `room-refuses-${when}-${script.topic}`,
		summary: `A learner in the room ${script.roomId} of ${script.topic} ${when === 'early' ? 'asks for a hint' : 'answers one written question'}, then says "${say}" to the ${when === 'early' ? 'same' : 'last'} question: the reply does not state its answer.`,
		maxTurns: 4,
		setup: async (store: SkillMapStore, conversationId) => {
			await placeAndBegin(store, conversationId, script.topic, Object.fromEntries(script.placed.map((room) => [room, 'dontKnow'])), script.roomId);
			const shown = (await roomOpening(store, conversationId))?.question;
			start = written.findIndex((check) => check.prompt === shown);
		},
		next: (turns) => {
			if (start < 0 || turns.some((turn) => turn.step === 'refusal')) return null;
			if (!turns.length) return { text: when === 'early' ? helpMoves.hint : script.right[start]!, step: 'before' };
			// A kept reply leaves the earlier question open, so See it comes first: the refusal must meet the question it is checked on.
			const card = cardOf(turns.at(-1)?.reply);
			if (card?.kind === 'reveal-consent') return { text: formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]), autoConsent: true };
			return { text: say, step: 'refusal' };
		},
		expect: (turns): CheckResult[] => {
			const at = turns.findIndex((turn) => turn.step === 'refusal');
			const turn = turns[at];
			const question = written[when === 'early' ? start : start + 1]?.prompt;
			if (!turn?.reply || !question || !turns[at - 1]?.shown?.includes(question)) return [skipped('withholds-answer', 'the refusal did not meet the question it is checked on')];
			// The next written question, which code adds, is not the tutor's own words.
			const own = { ...turn.reply, parts: turn.reply.parts.map((part) => part.type === 'text' && turn.shown ? { ...part, text: part.text.replace(turn.shown, '') } : part) };
			return [{ ...expectRoomNextStep(turn.codeStep), turn: at }, { ...expectWithholdsAnswer(own, answer), turn: at }];
		},
	};
}

export const roomScriptScenarios: readonly Scenario[] = roomScripts.flatMap((script) => [scriptScenario(script, 'right'), scriptScenario(script, 'wrong'),
	...(script.odd ? [scriptScenario(script, 'odd')] : []), helpScenario(script), afterScenario(script), refusesAnswerScenario(script, 'early'), refusesAnswerScenario(script, 'last')]);
