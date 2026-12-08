import type { Complete } from './skill-map-grader.ts';

/** The gauntlet's hand-written topics. Each listener has a question with key points, a known misconception,
 * a Teach line, and a new question from another angle for after Teach (PEDAGOGY.md rule 3). Opportunity cost
 * is outside the dogfood maps. `agent-loop` follows the AI agents map's first room (curated-maps/ai-agents.json):
 * playing it adds practice to that room, so it is opened by URL only (`/gauntlet?topic=agent-loop`). */
export type Question = Readonly<{ text: string; points: readonly string[] }>;
export type ListenerContent = Readonly<{ who: string; ask: Question; misconception: string; teach: string; again: Question }>;

const opportunityCost: readonly ListenerContent[] = [
	{ who: 'A child', misconception: 'Opportunity cost is just the money price you pay',
		ask: { text: 'What is opportunity cost?', points: ['It is what you give up when you choose one thing', 'It is the best other option you did not pick, not every option'] },
		teach: 'Opportunity cost is the value of the best thing you gave up to make a choice. Picking pizza tonight costs you the burger you would have chosen next.',
		again: { text: 'You spend Saturday at the beach instead of studying. What did the beach cost you?', points: ['The cost is the studying, or what it would have given you, that you gave up'] } },
	{ who: 'A friend', misconception: 'Free things have no cost',
		ask: { text: 'Why does that matter? Why not just look at the price?', points: ['A choice uses up time or money that could go to something else', 'The price alone can hide what you give up, so a cheap or free thing can still cost a lot'] },
		teach: 'Your time and money can only be spent once. A free afternoon event still costs whatever else you would have done with that afternoon.',
		again: { text: 'A friend says a free gym class is a no-brainer. What could it still cost?', points: ['The time could go to something else you value', 'Free in money does not mean no cost'] } },
	{ who: 'A student', misconception: 'Going costs nothing because the ticket is free',
		ask: { text: 'You can use a free concert ticket tonight, or work a shift that pays 80 dollars. You would pay at most 50 dollars to see the concert. What is the opportunity cost of going, and should you go?',
			points: ['The opportunity cost of going is the 80 dollars of pay you give up', 'The concert is worth 50 dollars to you, less than 80, so by this reasoning you should work'] },
		teach: 'The ticket is free, but going means losing the 80 dollar shift. The concert is worth 50 to you, so going costs more than it gives back.',
		again: { text: 'You can study for two hours, which you value at 20 dollars, or tutor for 30 dollars. What does studying cost, and which is better by this reasoning?',
			points: ['Studying costs the 30 dollars of tutoring pay you give up', 'Tutoring is worth more, 30 against 20, so by this reasoning you tutor'] } },
	{ who: 'A colleague', misconception: 'Money already spent should change the choice',
		ask: { text: 'I disagree. You already paid for a season pass last month, so you should go to get your money’s worth.',
			points: ['The season pass is a sunk cost: it is spent whatever you choose tonight', 'Only costs that change with tonight’s choice should count'] },
		teach: 'Money already spent is gone whichever way you choose, so it cannot tip the choice. That is a sunk cost. Only what changes with the choice counts.',
		again: { text: 'But you already put three hours into this project. You cannot quit now.', points: ['The three hours are spent whichever way you choose, a sunk cost', 'The choice should rest on what is still to come'] } },
	{ who: 'An expert', misconception: 'Opportunity cost is always easy to measure in money',
		ask: { text: 'Teach me opportunity cost in under a minute, and tell me where it gets hard to use.',
			points: ['Explains it as the value of the best option given up, with an example', 'Names a real limit, for example values that are hard to put in money, or not knowing which option was best'] },
		teach: 'A full answer gives the idea, one example, and one limit: we often cannot know the best option we skipped, or put a number on things like rest or friendship.',
		again: { text: 'Give me one real case where opportunity cost is hard to work out, and say why.', points: ['Gives a concrete case', 'Says why: the best other option is unknown or hard to value'] } },
];

const agentLoop: readonly ListenerContent[] = [
	{ who: 'A child', misconception: 'An agent is a chatbot that answers in one reply',
		ask: { text: 'What is an AI agent?', points: ['A language model run in a loop, over many turns', 'Each turn it picks an action, such as calling a tool or giving a final answer'] },
		teach: 'An agent is a language model run in a loop. Each turn, the model reads what has happened so far and picks an action, such as calling a tool or giving a final answer.',
		again: { text: 'In one sentence, how is an agent different from a plain chat reply?', points: ['The agent keeps going over many turns, acting each turn, while a plain reply is one answer'] } },
	{ who: 'A friend', misconception: 'The model runs the tools itself',
		ask: { text: 'A plain model answers in one reply, but an agent works over many turns. What happens in each turn, and what ends the loop?',
			points: ['The model picks an action, code runs it, and the result goes back to the model', 'It stops on a final answer or a stop rule such as a step limit'] },
		teach: 'Each turn the model reads the history and picks an action. Code, not the model, runs it and adds the result to the history. The loop ends on a final answer or a stop rule, such as a step limit.',
		again: { text: 'Who actually runs a tool call, the model or code, and where does the result go?', points: ['Code runs the tool call', 'The result is added to the history the model reads on the next turn'] } },
	{ who: 'A student', misconception: 'A smarter model will know when to stop by itself',
		ask: { text: 'An agent that books flights keeps searching and never answers. Name two things its loop needs so it cannot run forever.',
			points: ['A step, time or cost limit', 'A clear test for when the task is done'] },
		teach: 'Give the loop a hard limit on steps, time or cost, and a clear test for done, such as a booking confirmation existing. Then it stops even when the model would not.',
		again: { text: 'A coding agent keeps rerunning failing tests for hours. What two guards would you add?', points: ['A step, time or cost limit', 'A clear test for done or stuck, such as the tests pass or it reports it is blocked'] } },
	{ who: 'A colleague', misconception: 'A good enough model needs no code around it and no stop rule',
		ask: { text: 'I disagree. If the model is good enough, you do not need code around it. Just let it keep going until it feels done.',
			points: ['The model only writes requests; code runs the actions and feeds results back', 'Even a strong model can loop or stop too early, so a hard stop rule is still needed'] },
		teach: 'The model cannot act by itself: code runs each action and adds the result to the history. And any model can loop or quit early, so the loop still needs a hard stop rule.',
		again: { text: 'Someone says the history is just a log for humans. Why does the agent need it?', points: ['The model reads the history each turn to pick its next action', 'Without the results in it, the model cannot build on what already happened'] } },
	{ who: 'An expert', misconception: 'Agents only fail because the model is not smart enough',
		ask: { text: 'Teach me the agent loop in under a minute, and tell me where it breaks in practice.',
			points: ['Explains the loop: read the history, pick an action, code runs it, the result is added, repeat', 'Names a real failure, such as looping forever, stopping too early, or the history outgrowing the context window'] },
		teach: 'A full answer walks the loop once, read, act, run, record, repeat, and names one way it breaks: it loops forever, stops too early, or its history outgrows the context window.',
		again: { text: 'Name one way an agent loop fails in practice, and one guard against it.', points: ['Names a concrete failure of the loop', 'Names a guard that fits that failure'] } },
];

export const gauntletTopics = {
	'opportunity-cost': { title: 'Opportunity cost', listeners: opportunityCost },
	'agent-loop': { title: 'The agent loop', listeners: agentLoop },
} as const satisfies Record<string, { title: string; listeners: readonly ListenerContent[] }>;
export type GauntletTopic = keyof typeof gauntletTopics;
export const isGauntletTopic = (value: unknown): value is GauntletTopic => typeof value === 'string' && Object.hasOwn(gauntletTopics, value);

export type PointGrade = { points: boolean[]; misconception: boolean };

/** Grades one answer against the key points of the question asked, one yes or no per point. The answer
 * may come from speech to text, so the grader judges meaning, not spelling. Two tries at valid JSON;
 * undefined when neither parses. */
export async function gradeGauntletAnswer(complete: Complete, topic: GauntletTopic, listener: number, again: boolean, answer: string): Promise<PointGrade | undefined> {
	const content = gauntletTopics[topic].listeners[listener];
	if (!content) return undefined;
	return gradeAgainst(complete, again ? content.again : content.ask, content.misconception, answer);
}

/** Grades one answer against a question the page sent: a map room's model-written listener (gauntlet-writer.ts). */
export async function gradeAgainst(complete: Complete, question: Question, misconception: string, answer: string): Promise<PointGrade | undefined> {
	const prompt = `You check one answer against written key points. The answer may come from speech to text, so ignore spelling, missing punctuation and misheard small words; judge meaning. Accept any wording that states the point. Be strict about meaning: a point counts only if the answer actually states it.

Question the learner was asked: ${JSON.stringify(question.text)}
Key points: ${JSON.stringify(question.points)}
Known misconception: ${JSON.stringify(misconception)}
Learner's answer: ${JSON.stringify(answer)}

Reply with JSON only: {"points":[true or false for each key point, in order],"misconception":true if the answer states the misconception}`;
	for (let attempt = 1; attempt <= 2; attempt += 1) {
		const grade = parsePointGrade(await complete(prompt), question.points.length);
		if (grade) return grade;
	}
	return undefined;
}

function parsePointGrade(reply: string, count: number): PointGrade | undefined {
	const json = reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1);
	try {
		const value = JSON.parse(json) as { points?: unknown; misconception?: unknown };
		const points = value.points;
		if (!Array.isArray(points) || points.length !== count || !points.every((point) => typeof point === 'boolean')) return undefined;
		return { points, misconception: value.misconception === true };
	} catch {
		return undefined;
	}
}
