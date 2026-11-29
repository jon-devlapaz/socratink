import { lazy, Suspense, type Ref } from 'react';
import type { AnswerFields } from './client/chat-draft.ts';
import type { QuestionnaireItem } from '../questionnaire.ts';

const Surface = lazy(() => import('./grouping-stack.tsx'));

type SubmitStack = (answer: AnswerFields) => void;

export type StackProps = {
	choices: QuestionnaireItem['choices'];
	values: readonly string[];
	onChange?: (values: string[]) => void;
	name?: string;
	submitRef?: Ref<SubmitStack>;
	onSubmit?: SubmitStack;
};

export function GroupingStack(props: StackProps) {
	return <Suspense fallback={<p role="status">Loading slips…</p>}><Surface {...props} /></Suspense>;
}
