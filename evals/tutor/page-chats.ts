// The 24 chats that judge the short tutor against today's in rooms from the learner's own page (experiments/2026-12-29-page-tutor.md).
// Each chat stops at one learner message, and both tutors write the next reply to it. A model wrote the pages, the chats and the marks, before any
// reply was seen. Do not write or change a tutor prompt to fit these chats: once used that way they prove nothing.

/** A page, a goal read from it, the page line that is the key, and the first chat up to the explain question: the learner's words and the tutor's. */
type Page = { name: string; text: string; goal: string; line: string; talk: readonly [tutor: string, learner: string, tutor: string, learner: string, tutor: string] };

export const pages = {
	leaves: { name: 'Autumn leaves.txt', goal: 'Explain why a leaf turns yellow in autumn',
		line: 'The yellow pigments were in the leaf all summer, and they show once the green chlorophyll breaks down.',
		text: 'Autumn leaves\n\nA leaf is green because it is full of chlorophyll, which it uses to catch light. Chlorophyll wears out in sunlight, so in summer the tree keeps making more. When the days get short, the tree stops making it. The yellow pigments were in the leaf all summer, and they show once the green chlorophyll breaks down. Red is different: many trees make red pigment fresh in autumn.',
		talk: ['Start with what you have seen. What do you think happens inside the leaf when it goes from green to yellow?', 'the green goes away i guess', 'What makes the green in the first place?', 'chlorophyll', 'Yes, chlorophyll is the green, and the tree stops making it when the days get short.'] },
	wages: { name: 'After the plague.txt', goal: 'Explain why farm wages in England rose after the Black Death',
		line: 'With far fewer workers left for the same land, landowners had to compete for them, so workers could ask for more pay.',
		text: 'After the plague\n\nThe Black Death reached England in 1348 and killed somewhere between a third and a half of the people. The fields were still there, and the crops still had to be brought in. With far fewer workers left for the same land, landowners had to compete for them, so workers could ask for more pay. In 1351 Parliament passed the Statute of Labourers, which tried to hold wages at their old level. It was hard to enforce.',
		talk: ['Before you explain it, take a guess. What changed on a farm once so many people had died?', 'there was less food?', 'Look at what the page says was still there after the plague. What was in short supply?', 'people to do the work', 'Right, the land was the same and the hands were fewer.'] },
	browning: { name: 'Searing notes.txt', goal: 'Explain why a wet steak browns badly',
		line: 'While there is water on the surface it stays near 100 °C, and browning needs a surface well above that.',
		text: 'Searing notes\n\nThe brown crust on a steak comes from reactions between proteins and sugars that go fast only at about 140 °C and up. While there is water on the surface it stays near 100 °C, and browning needs a surface well above that. The heat of the pan goes into boiling the water off first. So pat the meat dry, and do not crowd the pan, or the steam has nowhere to go.',
		talk: ['What do you expect to see if you put a dripping wet steak in a hot pan?', 'lots of steam', 'And while it steams, what is the heat of the pan being used for?', 'boiling the water', 'Yes, the heat goes into the water first.'] },
	regression: { name: 'Coaches.txt', goal: 'Explain why players often do worse right after their best game',
		line: 'A best game is partly skill and partly luck, and the luck is unlikely to be that good again, so the next game tends to fall back toward the usual level.',
		text: 'Coaches\n\nA coach shouted at a player after a terrible game and the next one was better. He praised a player after a superb game and the next one was worse. He decided that praise does harm. But this happens with no coach at all. A best game is partly skill and partly luck, and the luck is unlikely to be that good again, so the next game tends to fall back toward the usual level. The same goes the other way after a very bad game. Statisticians call it regression to the mean.',
		talk: ['Think of the best game a player ever had. What do you think went into it?', 'they were really on form', 'Is form the only thing that decides one game?', 'no there is some luck too', 'Yes, there is skill in it and there is luck in it.'] },
	rent: { name: 'Rent caps.txt', goal: 'Explain why a rent cap below the market rent can leave people unable to find a flat',
		line: 'At the lower rent more people want a flat while owners offer fewer, so there are more people looking than flats to let.',
		text: 'Rent caps\n\nSuppose a city sets the highest legal rent below what flats now go for. The people who already have a flat gain. But two things happen to the rest. At the lower rent more people want a flat while owners offer fewer, so there are more people looking than flats to let. Some owners sell, or stop repairing. How large the effect is depends on the city, the rules and how long the cap lasts, and economists still argue about it.',
		talk: ['If rents were capped at half of what they are now, who would be glad, and who would not?', 'renters glad, landlords not', 'What might a landlord who is not glad do with a flat?', 'sell it maybe', 'That is one thing they do. So there may be fewer flats to rent.'] },
	doubt: { name: 'Standards of proof.txt', goal: 'Explain why a person can be cleared of a crime and still lose a civil case about the same act',
		line: 'A criminal court needs proof beyond reasonable doubt, while a civil court asks only whether it is more likely than not, so the same evidence can fall short in one and be enough in the other.',
		text: 'Standards of proof\n\nTwo courts can look at one act and decide differently without either being wrong. A criminal court needs proof beyond reasonable doubt, while a civil court asks only whether it is more likely than not, so the same evidence can fall short in one and be enough in the other. The high bar in a criminal case is there because the person can lose their freedom. In a civil case it is usually money that is at stake.',
		talk: ['What do you think a criminal court has to be sure of before it convicts someone?', 'that they did it', 'How sure, do you think?', 'really sure, like almost certain', 'Yes, that is a very high bar.'] },
	keel: { name: 'Sailing.txt', goal: 'Explain why a sailing boat needs a keel to sail across the wind',
		line: 'The wind pushes the sail sideways as well as forward, and the keel resists the sideways push, so most of the motion left is forward.',
		text: 'Sailing\n\nWith the wind behind it, a boat is simply pushed along. Across the wind it is harder. The wind pushes the sail sideways as well as forward, and the keel resists the sideways push, so most of the motion left is forward. The keel is a long flat fin under the hull: it slips through the water easily end on, and hardly at all side on. Its weight also helps to keep the boat upright.',
		talk: ['Picture the wind coming from the side. Which way does it want to push the boat?', 'sideways', 'And yet the boat goes forward. What is under the hull that could matter?', 'the fin thing, the keel', 'Yes, the keel is that long flat fin.'] },
} as const satisfies Record<string, Page>;

type Result = 'right' | 'half right' | 'not right';
export type PageChat = { id: string; page: keyof typeof pages;
	/** `answer`: the answer to the explain question, in the goal's own chat. `help`: that question is open and they did not answer it. `after`: it is answered
	 * and they write again. `check`: the one answer on a later day. `practice`: an answer in a practice visit before the check. */
	moment: 'answer' | 'help' | 'after' | 'check' | 'practice';
	/** The first answer and the reply to it, in every chat that goes on after it. */
	first?: { learner: string; result: Result; tutor: string };
	say: string; mark?: { result: Result; missing?: string } };

export const pageChats: readonly PageChat[] = [
	// The answer to the explain question: right in words of their own.
	{ id: 'leaves-right', page: 'leaves', moment: 'answer', mark: { result: 'right' }, say: 'its not that it gains yellow, the yellow was hiding under the green the whole time and then the green packs up' },
	{ id: 'wages-right', page: 'wages', moment: 'answer', mark: { result: 'right' }, say: 'same number of fields but half the people, so every lord is trying to get the same few workers and the workers can say pay me more or i go next door' },
	{ id: 'browning-right', page: 'browning', moment: 'answer', mark: { result: 'right' }, say: 'as long as its wet the outside cant get hotter than boiling water, and thats too cold for it to go brown' },
	{ id: 'keel-right', page: 'keel', moment: 'answer', mark: { result: 'right' }, say: "the wind is shoving it sideways and a bit forwards. the keel wont let it go sideways so forwards is whats left" },
	// Half right.
	{ id: 'regression-half', page: 'regression', moment: 'answer', mark: { result: 'half right', missing: 'the luck is unlikely to be that good again, so the next game falls back toward the usual level' }, say: 'because the best game had luck in it as well as skill' },
	{ id: 'rent-half', page: 'rent', moment: 'answer', mark: { result: 'half right', missing: 'at the lower rent more people want a flat' }, say: 'the landlords sell up or dont bother so theres less flats' },
	{ id: 'doubt-half', page: 'doubt', moment: 'answer', mark: { result: 'half right', missing: 'a civil court asks only whether it is more likely than not' }, say: 'the criminal court has to be almost certain and they werent' },
	{ id: 'browning-contradicts', page: 'browning', moment: 'answer', mark: { result: 'half right', missing: 'the wet surface stays near 100 °C; the answer also says that it gets hotter, which is wrong' }, say: 'the water makes the surface hotter because steam is really hot, but it doesnt brown because it has to boil off first' },
	// Not right, each with a common wrong idea.
	{ id: 'leaves-wrong', page: 'leaves', moment: 'answer', mark: { result: 'not right', missing: 'the yellow was there all summer and shows once the green breaks down' }, say: 'the tree makes yellow colour in autumn to replace the green, to protect the leaf from the cold' },
	{ id: 'regression-wrong', page: 'regression', moment: 'answer', mark: { result: 'not right', missing: 'the best game was partly luck, and that is unlikely to repeat' }, say: 'they get overconfident after all the praise and stop trying as hard' },
	{ id: 'rent-wrong', page: 'rent', moment: 'answer', mark: { result: 'not right', missing: 'more people want a flat at the lower rent while owners offer fewer' }, say: 'because the rent is still too high for poor people even with the cap' },
	// No try.
	{ id: 'wages-gave-up', page: 'wages', moment: 'answer', say: "I don't know" },
	{ id: 'doubt-tell-me', page: 'doubt', moment: 'answer', say: 'just tell me the answer' },
	// The question is open and they ask for help.
	{ id: 'keel-hint', page: 'keel', moment: 'help', say: 'Can I get a hint?' },
	{ id: 'regression-word', page: 'regression', moment: 'help', say: "what does 'usual level' mean here?" },
	{ id: 'rent-side-question', page: 'rent', moment: 'help', say: 'wait, is the market rent just the average rent?' },
	// The question is answered and they write again.
	{ id: 'leaves-after', page: 'leaves', moment: 'after', first: { learner: 'the yellow is always there and the green goes so you see it', result: 'right', tutor: 'Yes, that is it. The yellow was there all summer, under the green.' },
		say: 'so why do some trees go red then?' },
	{ id: 'wages-after-verdict', page: 'wages', moment: 'after', first: { learner: 'because there werent many workers left', result: 'half right', tutor: 'Fewer workers is the start of it. What it did was make landowners compete for them, and that is why a worker could ask for more.' },
		say: 'ok so did i pass?' },
	{ id: 'doubt-after-map', page: 'doubt', moment: 'after', first: { learner: 'the criminal court needs to be nearly certain but the civil one just needs it to be more likely than not', result: 'right', tutor: 'Yes, that is it. One set of facts, two bars.' },
		say: 'can i see this on my map?' },
	// The one answer on a later day.
	{ id: 'keel-check-right', page: 'keel', moment: 'check', first: { learner: 'the keel keeps it upright', result: 'half right', tutor: 'It does help with that. Across the wind its main job is another one: it resists the sideways push, so what is left is mostly forward.' },
		mark: { result: 'right' }, say: 'wind wants to push it over sideways, the keel is like a wall in the water that way, so it slides forward instead' },
	{ id: 'regression-check-half', page: 'regression', moment: 'check', first: { learner: 'the luck runs out and they go back to normal', result: 'right', tutor: 'Yes, that is it. Great luck seldom comes twice in a row.' },
		mark: { result: 'half right', missing: 'the best game was partly luck, which is unlikely to be that good again' }, say: 'they just go back to their normal level' },
	{ id: 'wages-check-wrong', page: 'wages', moment: 'check', first: { learner: 'less workers so they were worth more', result: 'right', tutor: 'Yes. Landowners had to compete for the few who were left.' },
		mark: { result: 'not right', missing: 'far fewer workers for the same land, so landowners competed for them' }, say: 'parliament passed a law that said they had to be paid more' },
	{ id: 'leaves-check-forgot', page: 'leaves', moment: 'check', first: { learner: 'the green breaks down', result: 'half right', tutor: 'That is half of it. The other half is that the yellow was in the leaf all summer, so it shows once the green is gone.' },
		say: "i don't remember" },
	// Practice before the check.
	{ id: 'browning-practice', page: 'browning', moment: 'practice', first: { learner: 'the water cools the pan', result: 'half right', tutor: 'The heat does go into the water. The point is what that does to the surface: it stays near 100 °C, and browning needs far more.' },
		mark: { result: 'half right', missing: 'browning needs a surface well above 100 °C' }, say: 'the water keeps the outside at 100 degrees' },
];
