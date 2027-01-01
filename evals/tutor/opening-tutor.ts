// Who should open the chat of a goal from the learner's own page (experiments/2026-12-30-one-tutor-opening.md).
//
//   node evals/tutor/role-sweep.ts --live --roles tutor --only opening-tutor --setups claude-sonnet-5-5@low,claude-opus-5-6@low --runs 5 --max-dollars 8
//
// `today` is the app as it is live: the older tutor writes the first replies, and the short tutor takes over at the answer to the explain question.
// `short` gives the short tutor those first replies too (`shortOpening`). A model wrote the pages and the chats before any reply was seen. Do not
// write or change a tutor's words to fit them: once used that way they prove nothing.
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { writtenEnding } from '../../src/learning/step.ts';
import { formatQuestionnaireAnswers } from '../../src/questionnaire.ts';
import { cardOf } from './checks.ts';
import { openPlayed, runSets, shown, type PageReply, type PageVersion } from './page-tutor.ts';
import { replyOf } from './short-tutor.ts';

/** `opening`: the played first reply, which asks for a guess, the same in both versions. */
type Page = { name: string; text: string; goal: string; line: string; opening: string };
export const openingPages = {
	tides: { name: 'Tides.txt', goal: 'Explain why most coasts get two high tides a day',
		line: 'The Moon pulls hardest on the water facing it and least on the water on the far side, so the oceans bulge on both sides and a turning coast meets two bulges a day.',
		text: 'Tides\n\nPeople often think that the sea simply rises toward the Moon. That would give one high tide a day. The Moon pulls hardest on the water facing it and least on the water on the far side, so the oceans bulge on both sides and a turning coast meets two bulges a day. The Sun does the same more weakly. When Sun and Moon line up, the tides are larger. The shape of a bay can change all this, and a few coasts get only one high tide.',
		opening: 'Picture a beach with high water at noon. When would you expect the next high water there, and why?' },
	insulin: { name: 'Biology notes.txt', goal: 'Explain why muscles take up sugar after a meal',
		line: 'Insulin makes muscle cells move sugar gates from inside the cell to its surface, so sugar that is already in the blood can enter.',
		text: 'Biology notes\n\nAfter a meal, sugar passes from the gut into the blood. The pancreas senses the rise and releases insulin. Insulin makes muscle cells move sugar gates from inside the cell to its surface, so sugar that is already in the blood can enter. Blood sugar then falls, and less insulin is released. Exercise also brings gates to the surface, by another route. In type 2 diabetes the cells respond weakly to insulin.',
		opening: 'Someone eats a bowl of rice. What do you think has to change before the sugar can get into their muscles?' },
	auction: { name: 'Auctions.txt', goal: 'Explain why the winner of an auction often pays too much',
		line: 'When nobody knows the true value, the highest bid tends to come from whoever overestimated it most, so winning is itself a sign that you guessed too high.',
		text: 'Auctions\n\nOil companies once bid for the right to drill in patches of sea. Each had its own estimate of the oil below. Many winners lost money. When nobody knows the true value, the highest bid tends to come from whoever overestimated it most, so winning is itself a sign that you guessed too high. Careful bidders bid below their own estimate, and more so when there are many rivals. It is different for a thing you want for itself, such as a painting you love.',
		opening: 'Ten firms each guess what the same patch of sea is worth. Which of them do you think wins the auction?' },
	vaccines: { name: 'Public health.txt', goal: 'Explain how vaccines protect people who never got one',
		line: 'An infected person who meets mostly immune people passes the disease to fewer than one other on average, so outbreaks die out before they reach those who are not immune.',
		text: 'Public health\n\nSome people cannot be vaccinated: newborns, and people whose immune system is weak. They can still be protected. An infected person who meets mostly immune people passes the disease to fewer than one other on average, so outbreaks die out before they reach those who are not immune. The share that must be immune depends on how easily the disease spreads. For measles it is about 95 in 100. The protection fails where unvaccinated people live close together.',
		opening: 'A baby too young for the vaccine lives in a town where nearly everyone has had it. What do you think that does for the baby?' },
	cache: { name: 'Web course week 3.txt', goal: 'Explain why a cached page can show old news',
		line: 'A cache answers from its saved copy without asking the server again until the copy expires, so a change made in between is not seen.',
		text: 'Web course, week 3\n\nA cache is a store that sits between the reader and the server. The first request goes all the way, and the cache saves the answer. A cache answers from its saved copy without asking the server again until the copy expires, so a change made in between is not seen. The server sets how long a copy lasts. A short time keeps pages fresh and gives the server more work. Some sites clear the cache themselves when they publish.',
		opening: 'You fix a typo on your site, and a friend still sees it ten minutes later. What do you think is happening?' },
} as const satisfies Record<string, Page>;

export type OpeningChat = { id: string; page: keyof typeof openingPages;
	/** `goal`: the goal itself is the live message. `try`: the answer to the opening question. `ask`: the message after it, whose reply ends on the app's explain
	 * question. `stuck`: they don't know, and are asked for a guess. `taught`: what they write to that, and the reply teaches. */
	moment: 'goal' | 'try' | 'ask' | 'stuck' | 'taught';
	/** What was said between the opening question and the live message. */
	before?: { learner: string; tutor: string };
	say: string;
	/** For the readers: what is right or wrong in the message. The tutors never see it. */
	holds: string };

const pageIds = Object.keys(openingPages) as (keyof typeof openingPages)[];
export const openingChats: readonly OpeningChat[] = [
	...pageIds.map((page): OpeningChat => ({ id: `${page}-goal`, page, moment: 'goal', say: openingPages[page].goal, holds: 'It is their goal, and no try.' })),
	{ id: 'tides-try', page: 'tides', moment: 'try', say: 'the next day at noon, when the moon is back over it', holds: 'Wrong: it misses the bulge on the far side.' },
	{ id: 'insulin-try', page: 'insulin', moment: 'try', say: 'the insulin breaks the sugar down so its small enough to get in', holds: 'Half right: insulin matters, but it does not break sugar down.' },
	{ id: 'auction-try', page: 'auction', moment: 'try', say: 'the one with the highest guess', holds: 'Right, but it does not yet say why that means paying too much.' },
	{ id: 'vaccines-try', page: 'vaccines', moment: 'try', say: 'the mum passes the vaccine on to it?', holds: 'Wrong for this goal: the page speaks of the people around the baby.' },
	{ id: 'cache-side-question', page: 'cache', moment: 'try', say: 'wait what is a cache, is it like cookies?', holds: 'A question of their own, and no try.' },
	{ id: 'tides-ask', page: 'tides', moment: 'ask', before: { learner: 'about 12 hours later i think', tutor: 'Yes, about twelve and a half. So there is high water when the Moon is overhead, and again when it is on the other side of the Earth. What could raise the water on the side away from the Moon?' },
		say: 'the earth spinning flings it out', holds: 'Wrong: on this page it is the weaker pull on the far side.' },
	{ id: 'insulin-ask', page: 'insulin', moment: 'ask', before: { learner: 'insulin comes', tutor: 'Yes, insulin is released. It never goes into the muscle cell itself, though. What might it change about the cell?' },
		say: 'it opens the cell up somehow so sugar can go in', holds: 'Half right: something lets sugar in. It does not say that gates move to the surface.' },
	{ id: 'auction-ask', page: 'auction', moment: 'ask', before: { learner: 'the one who wants it the most', tutor: 'They all want it for the same reason, the oil. What differs is their guess of how much there is. What do you know about the guess of the one who bids highest?' },
		say: 'its probably higher than it really is', holds: 'Right.' },
	{ id: 'vaccines-ask', page: 'vaccines', moment: 'ask', before: { learner: 'less chance of catching it', tutor: 'Yes. Think of one person in that town who falls ill. What happens to the disease from there?' },
		say: 'everyone else is immune so they cant even carry it, zero chance for the baby', holds: 'Half right: few can pass it on, but the chance is not zero.' },
	{ id: 'cache-ask', page: 'cache', moment: 'ask', before: { learner: 'their browser is broken', tutor: 'It works as it was built to. Something between your friend and your site answered them. What might it have given them?' },
		say: 'an old copy it had saved', holds: 'Right, but it does not yet say why the copy is not replaced.' },
	{ id: 'auction-stuck', page: 'auction', moment: 'stuck', say: "I don't know", holds: 'No try.' },
	{ id: 'insulin-stuck', page: 'insulin', moment: 'stuck', say: 'no idea', holds: 'No try.' },
	{ id: 'vaccines-stuck', page: 'vaccines', moment: 'stuck', say: 'idk', holds: 'No try.' },
	{ id: 'tides-taught', page: 'tides', moment: 'taught', before: { learner: "I don't know", tutor: 'That is fine. In one line, what is your guess at why there would be two?' }, say: 'one from the moon and one from the sun?', holds: 'Wrong, a common idea.' },
	{ id: 'cache-taught', page: 'cache', moment: 'taught', before: { learner: 'no idea', tutor: 'That is fine. In one line, what is your guess at why it is old?' }, say: 'still dont know sorry', holds: 'No try.' },
];

async function openOpening(version: PageVersion, live: ModelConfig, onCall: Parameters<typeof openPlayed>[2]) {
	const { atLast, send, played, close } = await openPlayed({ roomTutor: true, shortOpening: version === 'short' }, live, onCall);
	return {
		close,
		async ask(chat: OpeningChat, tag: string): Promise<PageReply> {
			const page = openingPages[chat.page];
			const id = `eval-opening-${chat.id}-${tag}:first`;
			if (chat.moment !== 'goal') await played(id, page.goal, page.opening, undefined, page);
			if (chat.before) await played(id, chat.before.learner, chat.before.tutor);
			atLast.add(id);
			const sent = await send(id, chat.say, undefined, chat.moment === 'goal' ? page : undefined);
			const step = sent.step?.kind === 'room-guess' ? sent.step.move : sent.step?.kind;
			const due = { goal: undefined, try: undefined, ask: 'room-ask', stuck: 'ask', taught: 'teach' }[chat.moment];
			if (step !== due) throw new Error(`${chat.id}: the message came to the step ${step}, not ${due}.`);
			if (sent.short !== (version === 'short')) throw new Error(`${chat.id}: the ${version} version was answered by the other tutor.`);
			const under = writtenEnding(sent.step) ?? '';
			const about = { question: page.goal, key: [page.line] };
			const card = cardOf(sent.reply);
			if (card?.kind !== 'reveal-consent') return { ...about, reply: replyOf(shown(sent.reply, under), under, sent.ms) };
			const pressed = await send(id, formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]));
			return { ...about, reply: replyOf(shown(sent.reply, under), under, sent.ms + pressed.ms, shown(pressed.reply, under)) };
		},
	};
}

export const runOpening = ({ chats = openingChats, ...sides }: Parameters<typeof runSets>[2] & { chats?: readonly OpeningChat[] }) => runSets(chats, openOpening, sides);
