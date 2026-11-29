import type { CardAnswer, PresentQuestionInput } from '../questionnaire.ts';

export const groupingLessons = {
	payments: {
		title: 'Payment retries',
		question: {
			prompt: 'Which slips belong to one book purchase?',
			choices: [
				{ value: 'first-checkout', label: '10:14 · $40.00\nMara taps Pay for a field guide.' },
				{ value: 'new-purchase', label: '10:18 · $40.00\nMara opens a fresh basket to buy a copy for her brother.' },
				{ value: 'retry-request', label: '10:15 · $40.00\nThe receipt never arrives. With the field guide still in her basket, Mara taps Pay.' },
			],
			grouping: true, reasoning: true,
		},
		hint: 'Every slip shows $40. Trace what Mara was trying to buy each time.',
		followUp: ({ values }: CardAnswer) => values.length === 3
			? 'You put all three slips together. How many books did Mara mean to buy?'
			: values.includes('new-purchase')
				? 'Your stack includes the copy for her brother. What connects that basket to the other slip you chose?'
				: 'The two taps are in one stack. If both reached the bank, how many charges would be fair?',
	},
	fractions: {
		title: 'Equivalent fractions',
		question: {
			prompt: 'Which cuts leave the same length of ribbon?',
			choices: [
				{ value: 'one-half', label: 'Blue ribbon · 1 metre\nCut it into 2 equal pieces. Keep 1.' },
				{ value: 'three-quarters', label: 'Gold ribbon · 1 metre\nCut it into 4 equal pieces. Keep 3.' },
				{ value: 'two-quarters', label: 'Red ribbon · 1 metre\nCut it into 4 equal pieces. Keep 2.' },
			],
			grouping: true, reasoning: true,
		},
		hint: 'All three ribbons start one metre long. Picture the part you keep.',
		followUp: ({ values }: CardAnswer) => values.length === 3
			? 'All three ribbons are in your stack. Which kept pieces would end at the same point on a ruler?'
			: values.includes('three-quarters')
				? 'Your stack includes three gold pieces. If you lined them up beside the other ribbon you kept, where would their ends land?'
				: 'You paired blue and red. A fourth ribbon is cut into eight equal pieces. How many would join your stack?',
	},
} satisfies Record<string, { title: string; question: PresentQuestionInput; hint: string; followUp: (answer: CardAnswer) => string }>;
