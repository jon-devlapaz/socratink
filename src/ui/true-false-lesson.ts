import type { CardAnswer, PresentQuestionInput } from '../questionnaire.ts';

type Specimen = 'rectangle' | 'square' | 'turned-square' | 'jazz' | 'jazz-live' | 'neither';

export type TruthLesson = {
	title: string;
	question: PresentQuestionInput;
	hint: string;
	test: (answer: CardAnswer) => { specimen: Specimen; question: string };
};

export const truthLessons = [
	{
		title: 'Squares & rectangles',
		question: {
			prompt: 'Which claims about shapes are true?',
			choices: [
				{ value: 'rectangle-square', label: 'Every rectangle is a square.' },
				{ value: 'square-rectangle', label: 'Every square is a rectangle.' },
				{ value: 'turned-square', label: 'A square turned onto one corner is still a square.' },
			],
			reasoning: true, trueFalse: true,
		},
		hint: 'For each claim, sketch a shape that could prove it wrong.',
		test({ values }) {
			if (values.includes('rectangle-square')) return { specimen: 'rectangle',
				question: 'You marked “Every rectangle is a square” true. Does this 5-by-2 rectangle fit both names?' };
			if (!values.includes('square-rectangle')) return { specimen: 'square',
				question: 'You marked “Every square is a rectangle” false. Which part of the definition of a rectangle would rule out this square?' };
			if (!values.includes('turned-square')) return { specimen: 'turned-square',
				question: 'You marked the turned-square claim false. When this square turns, what happens to its sides and angles?' };
			return { specimen: 'rectangle',
				question: 'You marked “Every rectangle is a square” false. Why is this one rectangle enough to settle a claim about every rectangle?' };
		},
	},
	{
		title: 'Playlist filters',
		question: {
			prompt: 'Which songs pass the playlist filter?',
			choices: [
				{ value: 'and-single', label: 'A song tagged only Jazz passes a Jazz AND Live filter.' },
				{ value: 'or-both', label: 'A song tagged both Jazz and Live passes a Jazz OR Live filter.' },
				{ value: 'or-neither', label: 'A song with neither tag passes a Jazz OR Live filter.' },
			],
			reasoning: true, trueFalse: true,
		},
		hint: 'Read AND as “both” and OR as “at least one.” Then test the tags on one song.',
		test({ values }) {
			if (values.includes('and-single')) return { specimen: 'jazz',
				question: 'You marked the Jazz-only claim true. Which of the two tags required by Jazz AND Live can you find on this track?' };
			if (!values.includes('or-both')) return { specimen: 'jazz-live',
				question: 'You marked the two-tag OR claim false. Does having both tags stop this track from having at least one?' };
			if (values.includes('or-neither')) return { specimen: 'neither',
				question: 'You marked the neither-tag claim true. Which tag on this track could let it into Jazz OR Live?' };
			return { specimen: 'jazz',
				question: 'You marked the Jazz-only AND claim false. If the filter changed to Jazz OR Live, would this track get in?' };
		},
	},
] satisfies [TruthLesson, ...TruthLesson[]];
