import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { questionnaireFromPresentQuestion, type QuestionnaireAnswer } from '../questionnaire.ts';
import { Button } from '@/components/ui/button';
import { cardSubmission, displayedLearnerTurn, type DisplayedTurn } from './chat-turns.ts';
import { groupingLessons } from './grouping-lesson.ts';
import { ActiveTurn } from './turn-view.tsx';
import './styles.css';
import './transcript.css';
import './reveal-mark.css';
import './chat-markdown.css';
import './questionnaire.css';
import './buttons.css';
import './grouping-preview.css';

function Preview() {
	const [lessonId, setLessonId] = useState<keyof typeof groupingLessons>('payments');
	const [attempt, setAttempt] = useState(0);
	return <main className="grouping-preview">
		<header className="lesson-masthead">
			<span className="lesson-wordmark">Socratink</span>
			<span className="lesson-mode">Rehearsal · Scripted replies</span>
			<Button type="button" variant="ghost" onClick={() => setAttempt(attempt + 1)}>Restart</Button>
		</header>
		<nav aria-label="Lessons">
			{Object.entries(groupingLessons).map(([id, lesson]) => <Button key={id} variant="ghost" type="button"
				aria-pressed={lessonId === id} onClick={() => {
					setLessonId(id as keyof typeof groupingLessons);
					setAttempt(attempt + 1);
				}}>{lesson.title}</Button>)}
		</nav>
		<h1 className="sr-only">{groupingLessons[lessonId].title}</h1>
		<Lesson key={attempt} lesson={groupingLessons[lessonId]} />
		<footer>Preview only. This practice stays out of your History.</footer>
	</main>;
}

function Lesson({ lesson }: { lesson: typeof groupingLessons[keyof typeof groupingLessons] }) {
	const [questionnaire] = useState(() => questionnaireFromPresentQuestion(lesson.question));
	const [clue, setClue] = useState<string>();
	const [answer, setAnswer] = useState<DisplayedTurn>();
	const source: DisplayedTurn = { role: 'Assistant', text: clue ?? '', questionnaire,
		submissionId: '1', ...(clue && { reveal: { kind: 'hint' } }) };

	function submit(answers: QuestionnaireAnswer[]) {
		const result = cardSubmission(source, answers, 'grouping-rehearsal');
		if (result?.cardHelp) {
			setClue(result.cardHelp.kind === 'hint' ? lesson.hint : 'Try a stack first. The next question will use what you put in it.');
			return;
		}
		if (result?.cardAnswer) setAnswer(displayedLearnerTurn(result.body, questionnaire, undefined, result.cardAnswer));
	}

	const noop = () => {};
	return answer?.cardAnswer ? <>
		<ActiveTurn item={answer} onSteer={noop} onQuestionnaireSubmit={noop} />
		<ActiveTurn item={{ role: 'Assistant', text: lesson.followUp(answer.cardAnswer) }} announce
			onSteer={noop} onQuestionnaireSubmit={noop} />
	</> : <ActiveTurn item={source} interactive onSteer={noop} onQuestionnaireSubmit={submit} />;
}

createRoot(document.getElementById('root')!).render(<Preview />);
