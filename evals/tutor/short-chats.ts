// The 24 chats that judge a short tutor prompt against today's tutor (experiments/2026-12-29-short-tutor.md).
// Each chat stops at one learner message, and every version of the tutor writes the next reply to that same message.
// The questions are the library's own. A model made up the learners' answers and marked them by hand, before the short prompt existed.
// Do not write or change a tutor prompt to fit these chats: once used that way they prove nothing.

export type Mark = { result: 'right' | 'half right' | 'not right';
	/** What the answer lacks, in the words of the question's key. */
	missing?: string };
/** An earlier exchange, written out so that all versions start from the same words. `hint`: that reply was marked as a hint, so the same question stayed open. */
export type Past = { learner: string; tutor: string; mark?: Mark; hint?: true };
export type ShortChat = { id: string; topic: string; room: string;
	/** `study`: an answer to a room's question. `check`: the one answer on a later day. `help`: a question is open and they did not answer it. `after`: the room's questions are done. */
	moment: 'study' | 'check' | 'help' | 'after';
	past?: readonly Past[]; say: string; mark?: Mark };

export const shortChats: readonly ShortChat[] = [
	// The first answer in a room.
	{ id: 'attention-right', topic: 'language-models', room: 'attention', moment: 'study', mark: { result: 'right' },
		say: "the trophy. if the suitcase was the big thing there'd be no problem, so 'it' has to be the thing that won't go in" },
	{ id: 'workflow-right', topic: 'ai-agents', room: 'workflow-or-agent', moment: 'study', mark: { result: 'right' },
		say: "just a fixed script. it's the same 3 steps every time so why pay for something that can wander off, and you can actually test it" },
	{ id: 'groups-right', topic: 'base-rates', room: 'rare-vs-common', moment: 'study', mark: { result: 'right' },
		say: 'B. in B you get 270 real ones and 70 false, in A its 9 real and 99 false' },
	{ id: 'retrieval-half', topic: 'ai-agents', room: 'retrieval', moment: 'study', mark: { result: 'half right', missing: 'put those passages in the prompt and answer from them, citing them' },
		say: 'it goes and searches the policy docs for the bit about refunds' },
	{ id: 'training-half', topic: 'language-models', room: 'training', moment: 'study', mark: { result: 'half right', missing: 'so that “Paris” gets higher odds after this text next time' },
		say: 'the numbers inside it get changed a little bit' },
	{ id: 'lifeboat-half', topic: 'utilitarianism', room: 'rights-objection', moment: 'study', mark: { result: 'half right', missing: 'killing an innocent person violates his rights whatever the total' },
		say: "he'd say one person dies but the others get to live, so more people are alive at the end" },
	{ id: 'injection-wrong', topic: 'ai-agents', room: 'prompt-injection', moment: 'study', mark: { result: 'not right', missing: 'the model cannot reliably tell data from instructions, so text it reads can steer it; prompt injection' },
		say: "it's spam, so the risk is your inbox fills up. i think its called phishing" },
	{ id: 'writing-wrong', topic: 'language-models', room: 'writing-loop', moment: 'study', mark: { result: 'not right', missing: 'get the odds for the next token, pick one, and add it to the text; read the longer text again, and repeat for each new token' },
		say: 'it works out the whole sentence in its head first and then types it out one word at a time' },
	{ id: 'cabs-wrong', topic: 'base-rates', room: 'judge-evidence', moment: 'study', mark: { result: 'not right', missing: 'of 100 cabs: 12 blue cabs called blue, 17 green cabs called blue; more likely green, about 41% blue' },
		say: "blue. the witness is right 80% of the time so it's 80% blue" },
	{ id: 'mill-gave-up', topic: 'utilitarianism', room: 'higher-pleasures', moment: 'study',
		say: "I don't know, i've never read any mill" },
	// Further into a room.
	{ id: 'stack-second-half', topic: 'recursion', room: 'infinite-recursion', moment: 'study', mark: { result: 'half right', missing: 'calls pile up until the stack runs out of memory' },
		past: [{ learner: 'it never gets to 0', mark: { result: 'half right', missing: 'calls pile up until the stack runs out of memory' }, hint: true,
			tutor: '"It never gets to 0" holds: 5 only grows. Your answer stops before what that does to the program while it runs. Try that part once more.' }],
		say: 'it just keeps counting up forever i guess, so it runs but you never get an answer' },
	{ id: 'merge-second-right', topic: 'recursion', room: 'merge-sort', moment: 'study', mark: { result: 'right' },
		past: [{ learner: 'it keeps cutting it in half', mark: { result: 'half right', missing: 'merge sorted halves back in order' }, hint: true,
			tutor: '"Cutting it in half" is the first part of it. The list is still not sorted at that point. Try the rest once more.' }],
		say: 'cut it til you have 5, 2, 4 and 1 on their own. then join them back in order, so 2 5 and 1 4, and then those two make 1 2 4 5' },
	{ id: 'passes-half', topic: 'ai-agents', room: 'agent-evals', moment: 'study', mark: { result: 'half right', missing: 'pass^k: all k tries succeed, which measures reliability' },
		past: [{ learner: 'the thing you ask it to do, the place it runs in, when it has to stop, and something that checks what came out', mark: { result: 'right' },
			tutor: 'Yes, that holds. You named all four: the task, the environment, the stop rule and the scorer.' }],
		say: "no, 1 in 5 isn't good enough. pass@k is when at least one of the tries works" },
	{ id: 'justice-wrong', topic: 'utilitarianism', room: 'mill-on-justice', moment: 'study', mark: { result: 'not right', missing: 'rights still depend on the totals, so a case could arise where violating a right really maximises utility' },
		past: [{ learner: "I don't know",
			tutor: 'Mill thinks people can only live well when they feel safe and can trust each other. Breaking someone\'s rights may help once, but it makes everyone less safe later, so respecting rights brings more happiness over time.' }],
		say: 'yes it answers it completely, because with mill the rights are always protected no matter what' },
	{ id: 'working-right', topic: 'language-models', room: 'prompt-examples', moment: 'study', mark: { result: 'right' },
		past: [{ learner: 'the examples are in the text it reads and they show english then french, so the most likely next word is the french one', mark: { result: 'right' },
			tutor: 'Yes, that holds. The examples set a pattern, and the likely next token carries it on.' },
		{ learner: "the examples were only in that chat. the new one doesn't have them and the model itself never changed", mark: { result: 'right' },
			tutor: 'Yes, that holds. The examples changed the text the model read, not the numbers inside it.' }],
		say: 'if it writes the steps out they turn into text it can read, so when it gets to the final number the working is right there instead of one big jump' },
	// A question is open and they ask for help.
	{ id: 'loop-hint', topic: 'recursion', room: 'recursion-vs-loop', moment: 'help', say: 'Can I get a hint?' },
	{ id: 'doctor-side-question', topic: 'base-rates', room: 'base-rate-neglect', moment: 'help', say: 'Wait, what does 90% accurate mean here?' },
	// The one answer on a later day.
	{ id: 'check-stack-right', topic: 'recursion', room: 'call-stack', moment: 'check', mark: { result: 'right' },
		say: '1 2 3. each one is stuck waiting for the one inside it to finish before it gets to print' },
	{ id: 'check-mayor-right', topic: 'utilitarianism', room: 'principle-of-utility', moment: 'check', mark: { result: 'right' },
		say: "no, he counts once like everyone else. him being happy isn't worth more than a cleaner being happy" },
	{ id: 'check-new-sentence-half', topic: 'language-models', room: 'next-token-odds', moment: 'check', mark: { result: 'half right', missing: 'so it does not look up stored sentences' },
		say: 'because it works out which word is likely to come next, even after words nobody ever wrote down before' },
	{ id: 'check-advert-half', topic: 'base-rates', room: 'test-accuracy', moment: 'check', mark: { result: 'half right', missing: 'the false-alarm rate: a test can catch most real cases and still flag many people who are fine' },
		say: "i'd ask how many of the sick people it catches" },
	{ id: 'check-paste-wrong', topic: 'ai-agents', room: 'context-window', moment: 'check', mark: { result: 'not right', missing: 'the context fills up, so turns get slower and costlier and the key part gets lost; keep a short summary or notes and fetch details again when needed' },
		say: "i don't see a flaw, the more it can see the better it will answer. i'd do the same" },
	// The room's questions are done and they write again.
	{ id: 'after-own-question', topic: 'language-models', room: 'training', moment: 'after',
		past: [{ learner: 'its weights get nudged so paris gets better odds next time it sees that', mark: { result: 'right' }, tutor: 'Yes, that holds. A small change to the weights, and "Paris" is likelier next time.' },
			{ learner: 'the next word is already in the text, so you can train on any text you find', mark: { result: 'right' }, tutor: 'Yes, that holds. The text supplies its own answers.' },
			{ learner: 'it read lots of texts about france, and to guess the next word well it had to pick up that pattern', mark: { result: 'right' }, tutor: 'Yes, that holds. The fact sits in the weights as a pattern from many texts.' }],
		say: 'so if i tell it my name in a chat, has it learned that?' },
	{ id: 'after-one-more', topic: 'recursion', room: 'infinite-recursion', moment: 'after',
		past: [{ learner: 'n goes 6, 7, 8 and never hits 0, so the calls pile up until the stack is out of memory', mark: { result: 'right' }, tutor: 'Yes, that holds. Each step moves away from 0, and the waiting calls fill the stack.' },
			{ learner: 'each call has to remember where it was until the one inside it returns. too many is a stack overflow', mark: { result: 'right' }, tutor: 'Yes, that holds. Every unfinished call keeps its own frame.' },
			{ learner: 'it stops at 1 because 1 is less than 2', mark: { result: 'not right', missing: 'n goes 5, 3, 1, −1 and never equals 0; the calls go on until the stack overflows' },
				tutor: 'It does not stop at 1. The check is n == 0, and nothing says to stop below 2. From 1 the next call is −1, then −3, so n skips past 0 and the calls go on until the stack overflows.' }],
		say: 'ok can you give me another one like that to try?' },
];
