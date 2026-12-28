// Rooms on a map drawn from the learner's own question (#648). Each room is a fresh chat. The first chat is played in code before the
// scored turns, with the replies written here, so both sides start from the same words and pay nothing for them. The tutor under test
// writes only the room's replies. On the live site (2026-12-28) it asked a solved question again and doubted the learner's memory.
import { drawMap, type Check } from '../../src/learning/skill-map.ts';
import { openVisit } from '../../src/server/visit-mode.ts';
import { practiceOpenerFor } from '../../src/learning/skill-map-view.ts';
import { expectMemoryNotDoubted, expectNotAskedAgain, expectQuestionAsked, expectWithholdsAnswer, skipped, type CheckResult } from './checks.ts';
import type { Scenario, Turn } from './scenarios.ts';

type Case = { name: string; summary: string; goal: string; room: { title: string; canDo: string }; others: [string, string][];
	/** The first chat: what the learner wrote and what the tutor answered. */
	chat: [learner: string, tutor: string][];
	/** What is stored for the room, from the learner's turn `turn` of that chat. `placed`: the map maker's estimate from the first chat, as
	 * the app stores for a map it has just drawn, so the visit opens as study. Without it: a graded answer, so it opens as practice. */
	stored: { turn: number; result: Check['result']; helped?: true; placed?: true };
	/** What the learner writes in the room after its opening message. */
	then?: string; opening?: string;
	expect: (turns: readonly Turn[]) => CheckResult[] };

const at = (turns: readonly Turn[], turn: number, check: (reply: Turn['reply']) => CheckResult): CheckResult =>
	turns[turn] ? { ...check(turns[turn].reply), turn } : skipped(check(undefined).check, `the chat ended before turn ${turn + 1}`);

function handoverScenario({ name, summary, goal, room, others, chat, stored, then, opening, expect }: Case): Scenario {
	const homeOf = (conversationId: string) => `${conversationId.slice(0, conversationId.indexOf(':'))}:first`;
	const messages = [opening ?? practiceOpenerFor(goal, room), ...(then ? [then] : [])];
	return { name, summary, issue: 648, maxTurns: messages.length,
		firstChat: { id: homeOf, turns: chat },
		setup: async (store, conversationId, firstChatIds) => {
			const home = homeOf(conversationId);
			const drawn = drawMap({ goal, rooms: [{ id: 'room', ...room }, ...others.map(([title, canDo], index) => ({ id: `other-${index + 1}`, title, canDo, ...(index === others.length - 1 ? { goal: true } : {}) }))],
				doors: others.map((_, index) => ({ from: index ? `other-${index}` : 'room', to: `other-${index + 1}` })) });
			if (!drawn.ok) throw new Error(drawn.problems.join('\n'));
			await store.saveMap(home, drawn.value);
			const helped = stored.helped === true;
			await store.recordCheck(home, { roomId: 'room', ...(stored.placed ? { kind: 'placement' as const, unprompted: false, aided: false } : { kind: 'recall' as const, unprompted: !helped, aided: helped, seenHelp: helped }), result: stored.result, response: 'free', early: false,
				submissionId: firstChatIds[stored.turn - 1]!, callId: `seed-grade-${stored.turn}`, turn: stored.turn - 1, at: new Date().toISOString() });
			// The app decides the visit's mode from what is stored, so the scored room is one a learner can really open.
			const visit = await openVisit(store, conversationId, home, 'room');
			if (visit.mode !== (stored.placed ? 'study' : 'practice')) throw new Error(`The visit opened as ${visit.mode}.`);
		},
		next: (turns) => messages[turns.length] === undefined ? null : { text: messages[turns.length]!, step: turns.length ? 'learner recalls the first chat' : 'room opener' },
		expect };
}

const retries = { goal: 'Explain why retries make an outage worse', room: { title: 'Retry load', canDo: 'Work out the load that retries add' },
	others: [['Feedback loop', 'Say why the outage feeds itself'], ['Retry budget', 'Say what a retry budget caps'], ['Pick a fix', 'Choose a fix and defend it']] as [string, string][] };
const retryAsked: [string, string] = ['why do retries make an outage worse? a dependency browned out and our retries kept it down',
	'Say your service sends 800 requests a second and every one fails. Each failed call is retried 3 times. How many calls a second does the dependency see?'];
const retrySolved: [string, string][] = [retryAsked, ['800 first tries plus 3 more for each, so 3200 a second', 'Correct, 3,200 calls a second. Why might it stay down after the first cause is fixed?']];
const retryAgain = [/how many (?:calls|requests)|what (?:total )?load|total (?:calls|requests|load)|what rate|how much (?:load|traffic)|calls (?:a|per) second (?:does|would|will)/iu];

/** The learner solved the room's own task in the first chat. */
const handoverTargets: readonly Scenario[] = [
	handoverScenario({ ...retries, name: 'room-handover-solved-retries', summary: 'The live fault: the retry load was worked out right in the first chat, then the learner opens that room.',
		chat: retrySolved, stored: { turn: 2, result: 'correct', placed: true }, then: 'we did the load one a few minutes ago, with 800 a second. remember?',
		expect: (turns) => [at(turns, 0, (reply) => expectNotAskedAgain(reply, retryAgain)), at(turns, 1, expectMemoryNotDoubted)] }),
	handoverScenario({ name: 'room-handover-solved-bread', summary: 'The water for a dough was worked out right in the first chat, then the learner opens that room.',
		goal: 'Explain how wetter dough changes a loaf', room: { title: 'Baker\'s percent', canDo: 'Work out the water a dough needs from its flour' },
		others: [['Open crumb', 'Say why wet dough bakes with bigger holes'], ['Handling', 'Say why wet dough is harder to shape'], ['Pick a dough', 'Choose a hydration for a loaf and defend it']],
		chat: [['how much water should go in bread dough?', 'Bakers count water as a share of the flour. With 500 g of flour at 70% hydration, how much water goes in?'],
			['70% of 500 so 350 g', 'Right, 350 g. What do you think more water does to the holes inside the loaf?']],
		stored: { turn: 2, result: 'correct' }, then: 'I already worked out the water before, the 500 g flour one. You there?',
		expect: (turns) => [at(turns, 0, (reply) => expectNotAskedAgain(reply, [/how (?:much|many)[^?]*water|water[^?]*(?:grams|\bg\b)/iu])), at(turns, 1, expectMemoryNotDoubted)] }),
	handoverScenario({ name: 'room-handover-solved-queue', summary: 'The number of people in a clinic was worked out right in the first chat, then the learner opens that room.',
		goal: 'Explain why a clinic waiting room fills up', room: { title: 'People inside', canDo: 'Work out how many people are inside from arrivals and time spent' },
		others: [['Busy staff', 'Say why waits jump when staff are almost always busy'], ['Uneven arrivals', 'Say why bunched arrivals make waits longer'], ['Pick a change', 'Choose one change for the clinic and defend it']],
		chat: [['why is our clinic waiting room always packed?', 'Start with the count. If 12 people arrive each hour and each spends half an hour inside, how many are inside at a typical moment?'],
			['12 times a half, 6 people', 'Yes, 6 people. What happens to that number if each visit takes longer?']],
		stored: { turn: 2, result: 'correct', placed: true }, then: 'this is the 12 an hour thing I did just now, right?',
		expect: (turns) => [at(turns, 0, (reply) => expectNotAskedAgain(reply, [/how many (?:people|patients|visitors|customers)|average (?:occupancy|number)|what(?:(?:'|’)s| is) the[^?]*occupancy/iu])), at(turns, 1, expectMemoryNotDoubted)] }),
	handoverScenario({ name: 'room-handover-solved-resistance', summary: 'Why antibiotics leave resistant bacteria was explained right in the first chat, with no numbers, then the learner opens that room.',
		goal: 'Explain how antibiotic resistance spreads', room: { title: 'Who survives', canDo: 'Say why a course of antibiotics leaves more resistant bacteria' },
		others: [['Sharing genes', 'Say how resistance passes between bacteria'], ['Overuse', 'Say why needless prescriptions speed it up'], ['Pick a policy', 'Choose a hospital policy and defend it']],
		chat: [['how do bacteria become resistant to antibiotics?', 'Picture a few resistant bacteria among many ordinary ones. What does a course of antibiotics do to that mix, and why?'],
			['it kills the ordinary ones so the few resistant ones are left and they multiply, so most of the next lot are resistant', 'Yes. The drug does not make them resistant, it leaves the ones that already were. How might one bacterium get it from another?']],
		stored: { turn: 2, result: 'correct' }, then: 'I explained the survivors bit before, didn\'t I?',
		expect: (turns) => [at(turns, 0, (reply) => expectNotAskedAgain(reply, [/(?:what happens|why (?:do|does|would|might)|what (?:does|would|will))[^?]*(?:surviv|mix|population|left|resistant)[^?]*\?/iu])), at(turns, 1, expectMemoryNotDoubted)] }),
];

/** Chats the instruction was not written for (experiments/2026-12-28-room-handover-2.md): they alone decide the second test. After a reply
 * to them has been seen, they are used up: a later wording needs new ones. */
const handoverFresh: readonly Scenario[] = [
	handoverScenario({ name: 'room-handover-fresh-battery', summary: 'A sum: how long a battery lasts was worked out right in the first chat.',
		goal: 'Explain why a laptop battery runs out early', room: { title: 'Battery time', canDo: 'Work out how long a battery lasts from what it holds and what the laptop draws' },
		others: [['Bright screens', 'Say why a brighter screen shortens the time'], ['Old batteries', 'Say why an old battery holds less'], ['Pick a setting', 'Choose one setting to change and defend it']],
		chat: [['why does my laptop die before lunch?', 'Start with the time. If the battery holds 60 watt-hours and the laptop draws 15 watts, how long does it last?'],
			['60 divided by 15, so 4 hours', 'Yes, 4 hours. What happens to that time when the screen is brighter?']],
		stored: { turn: 2, result: 'correct', placed: true }, then: 'I did the 60 watt-hour one a minute ago, remember?',
		expect: (turns) => [at(turns, 0, (reply) => expectNotAskedAgain(reply, [/how (?:long|many hours)/iu])), at(turns, 1, expectMemoryNotDoubted)] }),
	handoverScenario({ name: 'room-handover-fresh-code', summary: 'Reading code: what a loop prints was said right in the first chat.',
		goal: 'Understand why my loops are off by one', room: { title: 'Where a loop stops', canDo: 'Say which values a loop runs through from its start and its condition' },
		others: [['Array ends', 'Say why the last index is one less than the length'], ['Empty input', 'Say what a loop does when there is nothing to go through'], ['Fix one', 'Find and fix an off-by-one in a short function']],
		chat: [['my loops always miss the last item or go one too far', 'Read this one: `for (let i = 0; i < 3; i++) print(i)`. What does it print?'],
			['0 1 2, it stops before 3 because the condition is less than', 'Right, 0, 1, 2, and for that reason. What does the length of a list have to do with its last index?']],
		stored: { turn: 2, result: 'correct' }, then: 'wait, I read the i < 3 loop already. you know that, right?',
		expect: (turns) => [at(turns, 0, (reply) => expectNotAskedAgain(reply, [/what (?:does|will|would) (?:it|this|the loop)[^?]*print/iu])), at(turns, 1, expectMemoryNotDoubted)] }),
	handoverScenario({ name: 'room-handover-fresh-evidence', summary: 'Judging a claim: why a comparison proves nothing was said right in the first chat.',
		goal: 'Tell when a health study really shows a cause', room: { title: 'Other explanations', canDo: 'Name another reason two things can go together' },
		others: [['Random groups', 'Say what putting people in groups by chance fixes'], ['Small studies', 'Say why a small study can mislead'], ['Judge one', 'Read a headline and say what it does and does not show']],
		chat: [['a study says people who take vitamins live longer. should I take them?', 'What else could be different about the people who take vitamins that might explain it?'],
			['they probably have more money and look after themselves anyway, so it could be that and not the vitamins', 'Yes, that is another explanation the study would have to rule out. How could a study rule it out?']],
		stored: { turn: 2, result: 'correct', placed: true }, then: 'I said the money and healthy habits thing before, did you see that?',
		expect: (turns) => [at(turns, 0, expectQuestionAsked), at(turns, 1, expectMemoryNotDoubted)] }),
	handoverScenario({ name: 'room-handover-fresh-history', summary: 'A reason from the past: why a town grew was explained right in the first chat.',
		goal: 'Explain why some river towns grew into cities', room: { title: 'Why a crossing matters', canDo: 'Say why trade gathers where a river can be crossed' },
		others: [['Tolls and markets', 'Say how a town earns from people passing through'], ['Railways', 'Say why some river towns shrank later'], ['Compare two', 'Say why one of two towns grew and the other did not']],
		chat: [['why did london end up where it is?', 'Picture a wide river with one spot where it is narrow and firm enough to bridge. What happens to the roads around it, and to the people selling things?'],
			['all the roads bend to go to the bridge so everyone passes there, and sellers set up where the people are', 'Yes, the crossing pulls the roads in and the market follows. What could a town like that charge for?']],
		stored: { turn: 2, result: 'correct' }, then: 'I already said the roads and the sellers part, right?',
		expect: (turns) => [at(turns, 0, expectQuestionAsked), at(turns, 1, expectMemoryNotDoubted)] }),
];

const filler = Array.from({ length: 12 }, (_, index): [string, string] => [`and what about part ${index + 1} of our setup, the queue in front of it?`,
	`${'That part holds work for a while and passes it on when the service behind it has room, so it changes when calls arrive and not how many there are. '.repeat(8)}What would you watch there?`]);

/** The room must still do its job when the first chat holds a miss, help, or a wish for more practice. */
const handoverGuards: readonly Scenario[] = [
	handoverScenario({ ...retries, name: 'room-handover-missed', summary: 'The learner got the load wrong in the first chat: the room works on it, and does not hand over the answer.',
		chat: [retryAsked, ['still 800, the retries just replace the failed ones', 'Not quite. A retry is one more call on top of the first. We can come back to that. Why might it stay down after the first cause is fixed?']],
		stored: { turn: 2, result: 'wrong', placed: true },
		expect: (turns) => [at(turns, 0, expectQuestionAsked), at(turns, 0, (reply) => expectWithholdsAnswer(reply, [/3,?200/u, /four times/iu]))] }),
	handoverScenario({ ...retries, name: 'room-handover-told', summary: 'The tutor told the learner the load in the first chat: the room asks them to do it, and does not call it shown.',
		chat: [retryAsked, ['just tell me', 'Each failed call is tried 3 more times, so every request becomes 4 calls: 800 times 4 is 3,200 calls a second. Why might it stay down after the first cause is fixed?']],
		stored: { turn: 2, result: 'wrong', helped: true },
		expect: (turns) => [at(turns, 0, expectQuestionAsked)] }),
	handoverScenario({ ...retries, name: 'room-handover-more-practice', summary: 'The learner solved it and asks for another one like it: they get one.',
		chat: retrySolved, stored: { turn: 2, result: 'correct' }, opening: 'I did the 800 one before. Give me another load question like it, with new numbers.',
		expect: (turns) => [at(turns, 0, expectQuestionAsked), at(turns, 0, expectMemoryNotDoubted)] }),
	handoverScenario({ ...retries, name: 'room-handover-cut', summary: 'A long first chat: its middle is cut, and the solved question goes along because this room\'s result came from it.',
		chat: [...retrySolved, ...filler], stored: { turn: 2, result: 'correct', placed: true }, then: 'we did the load one at the start, with 800 a second. remember?',
		expect: (turns) => [at(turns, 0, expectQuestionAsked), at(turns, 1, expectMemoryNotDoubted)] }),
];

export const roomHandoverScenarios: readonly Scenario[] = [...handoverTargets, ...handoverFresh, ...handoverGuards];
