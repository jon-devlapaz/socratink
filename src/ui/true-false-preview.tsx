import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@/components/ui/button';
import { questionnaireFromPresentQuestion, type CardAnswer, type QuestionnaireAnswer, type QuestionnaireHelp } from '../questionnaire.ts';
import { cardSubmission, displayedLearnerTurn, type DisplayedTurn } from './chat-turns.ts';
import { ActiveTurn } from './turn-view.tsx';
import { truthLessons, type TruthLesson } from './true-false-lesson.ts';
import './styles.css';
import './transcript.css';
import './reveal-mark.css';
import './chat-markdown.css';
import './questionnaire.css';
import './buttons.css';
import './grouping-preview.css';
import './true-false-preview.css';

const noop = () => {};
type Submission = { body: string; answer: CardAnswer };
type Example = ReturnType<TruthLesson['test']>['specimen'];

const shapeLabels = {
	rectangle: 'A rectangle five grid units wide and two units high.',
	square: 'A square three grid units wide and three units high.',
	'turned-square': 'A square resting on one corner. All four sides have equal length.',
};
const trackTags = { jazz: 'Jazz', 'jazz-live': 'Jazz, Live', neither: 'Folk, Acoustic' };

function ExampleSlip({ example }: { example: Example }) {
	if (example === 'jazz' || example === 'jazz-live' || example === 'neither') {
		return <div className="truth-example truth-track"><span>Track tags</span><strong>{trackTags[example]}</strong></div>;
	}
	return <div className="truth-example truth-shape" role="img" aria-label={shapeLabels[example]}>
		<i className={example} />
	</div>;
}

function Lesson({ lesson }: { lesson: TruthLesson }) {
	const [questionnaire] = useState(() => questionnaireFromPresentQuestion(lesson.question));
	const [submissions, setSubmissions] = useState<Submission[]>([]);
	const [editing, setEditing] = useState(true);
	const [help, setHelp] = useState<QuestionnaireHelp>();
	const followUp = useRef<HTMLElement>(null);
	const latest = submissions.at(-1);
	const earlier = editing ? submissions : submissions.slice(0, -1);
	const source: DisplayedTurn = {
		role: 'Assistant', questionnaire, submissionId: String(submissions.length + 1),
		text: help === 'hint' ? lesson.hint : help === 'unknown' ? 'Pick one claim. Try a concrete example before choosing a side.' : '',
		...(help === 'hint' && { reveal: { kind: 'hint' } }),
	};

	useEffect(() => {
		if (!editing) followUp.current?.focus();
	}, [editing]);

	function submit(answers: QuestionnaireAnswer[]) {
		const result = cardSubmission(source, answers, 'true-false-rehearsal');
		if (result?.cardHelp) {
			setHelp(result.cardHelp.kind);
			return;
		}
		if (!result?.cardAnswer) return;
		setSubmissions([...submissions, { body: result.body, answer: result.cardAnswer }]);
		setEditing(false);
		setHelp(undefined);
	}

	function submittedTurn({ body, answer }: Submission) {
		const turn = displayedLearnerTurn(body, questionnaire, undefined, answer);
		return <ActiveTurn item={turn} onSteer={noop} onQuestionnaireSubmit={noop} />;
	}

	const test = latest && lesson.test(latest.answer);
	return <>
		{!editing && latest && test ? <>
			<section className="truth-follow-up" aria-label="Follow-up question" tabIndex={-1} ref={followUp}>
				<ActiveTurn item={{ role: 'Assistant', text: test.question }} onSteer={noop} onQuestionnaireSubmit={noop} />
				<ExampleSlip example={test.specimen} />
				<Button type="button" variant="secondary" className="questionnaire-button" onClick={() => setEditing(true)}>Revise placements</Button>
			</section>
			{submittedTurn(latest)}
		</> : <ActiveTurn item={source} interactive onSteer={noop} onQuestionnaireSubmit={submit}
			questionDraft={latest && { initial: { values: latest.answer.values, falseValues: latest.answer.falseValues,
				freeform: latest.answer.freeform ?? '' }, save: noop }} />}
		{earlier.map((entry, index) => <details key={index} className="truth-earlier">
			<summary>Earlier placements · attempt {index + 1}</summary>
			{submittedTurn(entry)}
		</details>)}
	</>;
}

function Preview() {
	const [lesson, setLesson] = useState<TruthLesson>(truthLessons[0]);
	const [attempt, setAttempt] = useState(0);
	return <main className="grouping-preview">
		<header className="lesson-masthead">
			<span className="lesson-wordmark">Socratink</span>
			<span className="lesson-mode">Rehearsal · Scripted replies</span>
			<Button type="button" variant="ghost" onClick={() => setAttempt(n => n + 1)}>Restart</Button>
		</header>
		<nav aria-label="Lessons">
			{truthLessons.map(option => <Button key={option.title} type="button" variant="ghost" aria-pressed={lesson === option}
				onClick={() => setLesson(option)}>{option.title}</Button>)}
		</nav>
		<h1 className="sr-only">True or false? {lesson.title}</h1>
		<Lesson key={lesson.title + attempt} lesson={lesson} />
		<footer>Preview only. This practice stays out of your History.</footer>
	</main>;
}

createRoot(document.getElementById('root')!).render(<Preview />);
