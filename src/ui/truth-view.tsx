import { lazy, Suspense, type Ref } from 'react';
import type { QuestionnaireItem } from '../questionnaire.ts';
import type { AnswerFields } from './client/chat-draft.ts';

const Surface = lazy(() => import('./truth-board.tsx'));

type SubmitTruthBoard = (answer: AnswerFields) => void;

export type TruthBoardProps = {
	choices: QuestionnaireItem['choices'];
	values: readonly string[];
	falseValues: readonly string[];
	onChange?: (values: string[], falseValues: string[]) => void;
	submitRef?: Ref<SubmitTruthBoard>;
	onSubmit?: SubmitTruthBoard;
};

export function TrueFalseBoard(props: TruthBoardProps) {
	return <Suspense fallback={<p role="status">Loading claims…</p>}><Surface {...props} /></Suspense>;
}
