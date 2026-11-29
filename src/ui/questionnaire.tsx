import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Kbd } from '@/components/ui/kbd';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import type { QuestionnaireAnswer, QuestionnaireDefinition } from '../questionnaire.ts';
import { GroupingStack } from './grouping-view.tsx';
import { TrueFalseBoard } from './truth-view.tsx';
import type { AnswerFields, QuestionDraft } from './client/chat-draft.ts';

const arrowSteps = new Map([['ArrowUp', -1], ['ArrowDown', 1], ['ArrowLeft', -1], ['ArrowRight', 1]]);

type QuestionnaireProps = {
	draft?: QuestionDraft;
	definition: QuestionnaireDefinition;
	canAskForHelp: boolean;
	moreOptions?: ReactNode;
	onSubmit: (answers: QuestionnaireAnswer[]) => void;
};

export function Questionnaire({ definition, canAskForHelp, draft, onSubmit, moreOptions }: QuestionnaireProps) {
	const id = useId();
	const section = useRef<HTMLFieldSetElement>(null);
	const [answer, setAnswer] = useState<AnswerFields>(() => draft?.initial ?? { values: [], freeform: '' });
	const [invalid, setInvalid] = useState(false);
	const [skipped, setSkipped] = useState(false);
	const item = definition.items[0]!;
	const consent = definition.kind === 'reveal-consent';
	const grouping = definition.kind === 'grouping';
	const trueFalse = definition.kind === 'true-false';
	const paperBoard = grouping || trueFalse;
	const submitBoard = useRef<(fields: AnswerFields) => void>(null);
	useEffect(() => { section.current?.focus({ preventScroll: true }); }, []);

	function edit(next: AnswerFields) {
		setAnswer(next);
		draft?.save(next);
		setInvalid(false);
		setSkipped(false);
	}

	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (consent) return;
		const values = item.choices.map(choice => choice.value).filter(value => answer.values.includes(value));
		const freeform = paperBoard ? answer.freeform : answer.freeform.trim();
		const falseValues = trueFalse ? item.choices.map(choice => choice.value).filter(value => answer.falseValues?.includes(value)) : undefined;
		const incomplete = trueFalse
			? item.choices.some(({ value }) => values.includes(value) === falseValues?.includes(value))
			: grouping ? values.length < 2 : item.required && values.length === 0 && !freeform;
		if (incomplete) {
			setInvalid(true);
			section.current?.querySelector<HTMLElement>('[data-choice-for], [data-freeform-for]')?.focus();
			return;
		}
		if (paperBoard) {
			submitBoard.current?.({ values, ...(falseValues && { falseValues }), freeform });
			return;
		}
		onSubmit([{ name: item.name, values, ...(freeform && { freeform }), ...(skipped && { skipped }) }]);
	}

	function submitPlacement({ values, falseValues, freeform }: AnswerFields) {
		onSubmit([{ name: item.name, values, ...(falseValues && { falseValues }), ...(freeform && { freeform }) }]);
	}

	function handleKeyDown(event: KeyboardEvent<HTMLFormElement>) {
		if (consent || event.altKey || event.ctrlKey || event.metaKey) return;
		if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
		if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
		if (event.target instanceof HTMLTextAreaElement) {
			if (event.key === 'Enter' && !event.shiftKey) {
				event.preventDefault();
				event.currentTarget.requestSubmit();
			}
			return;
		}
		const index = item.choices.findIndex(choice => choice.shortcut?.toLowerCase() === event.key.toLowerCase());
		if (index < 0) return;
		event.preventDefault();
		document.getElementById(`${id}-choice-${index}`)?.click();
	}

	function moveRadio(event: KeyboardEvent<HTMLButtonElement>, index: number) {
		const step = arrowSteps.get(event.key);
		if (!step || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
		// Radix defers arrow focus. A quick key release can otherwise leave the old answer checked.
		event.preventDefault();
		const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
		const offset = horizontal && event.currentTarget.matches(':dir(rtl)') ? -step : step;
		const next = (index + offset + item.choices.length) % item.choices.length;
		const radio = document.getElementById(`${id}-choice-${next}`);
		radio?.focus();
		radio?.click();
	}

	const choices = paperBoard ? [] : item.choices.map((choice, index) => {
		if (consent) return (
			<Button key={choice.value} type="button" className="questionnaire-button"
				variant={index === item.choices.length - 1 ? 'default' : 'secondary'}
				onClick={() => onSubmit([{ name: item.name, values: [choice.value] }])}>
				{choice.label}
			</Button>
		);
		const choiceId = `${id}-choice-${index}`;
		const choiceProps = { id: choiceId, value: choice.value, 'data-choice-for': item.name };
		return (
			<Label className="questionnaire-choice" key={choice.value} htmlFor={choiceId}>
				{item.multiple
					? <Checkbox {...choiceProps} name={item.name} checked={answer.values.includes(choice.value)}
						onCheckedChange={checked => edit({ ...answer, values: checked === true
							? [...answer.values, choice.value] : answer.values.filter(value => value !== choice.value) })} />
					: <RadioGroupItem {...choiceProps} onKeyDown={event => moveRadio(event, index)} />}
				<span className="questionnaire-choice-copy">
					<span className="questionnaire-choice-label">{choice.label}</span>
					{choice.description && <span className="questionnaire-choice-description">{choice.description}</span>}
				</span>
				{choice.shortcut && <Kbd>{choice.shortcut.toUpperCase()}</Kbd>}
			</Label>
		);
	});

	const reasoning = item.input && (
		<div className="questionnaire-freeform-label">
			<Label htmlFor={`${id}-freeform`}>{item.input.label}</Label>
			<Textarea id={`${id}-freeform`} rows={2} name={`${item.name}__freeform`} data-freeform-for={item.name}
				placeholder={item.input.placeholder} value={answer.freeform}
				onChange={event => edit({ ...answer, freeform: event.target.value })} />
		</div>
	);

	return (
		<form className="questionnaire" aria-label={definition.kind === 'quiz' ? 'Quiz' : 'Questions'}
			onSubmit={submit} onKeyDown={handleKeyDown}>
			<fieldset ref={section} className="questionnaire-item" data-item={item.name} data-skipped={skipped}
				tabIndex={-1} aria-invalid={invalid || undefined}
				aria-describedby={[item.description && `${id}-description`, `${id}-error`].filter(Boolean).join(' ')}>
				<legend id={`${id}-prompt`}>{item.prompt}</legend>
				{item.description && <p id={`${id}-description`} className="questionnaire-description">{item.description}</p>}
				{trueFalse ? <TrueFalseBoard choices={item.choices} values={answer.values} falseValues={answer.falseValues ?? []}
					submitRef={submitBoard} onSubmit={submitPlacement}
					onChange={(values, falseValues) => edit({ ...answer, values, falseValues })} />
					: grouping ? <GroupingStack choices={item.choices} values={answer.values} name={item.name} submitRef={submitBoard}
						onSubmit={submitPlacement} onChange={values => edit({ ...answer, values })} /> : consent ? <div className="questionnaire-consent-actions">
					<div className="questionnaire-choices">{choices}</div>{moreOptions}
				</div> : choices.length > 0 && (item.multiple
					? <div className="questionnaire-choices">{choices}</div>
					: <RadioGroup name={item.name} className="questionnaire-choices" aria-labelledby={`${id}-prompt`}
						value={answer.values[0] ?? ''} onValueChange={value => edit({ ...answer, values: [value] })}>{choices}</RadioGroup>)}
				{paperBoard && reasoning ? <details className="stack-reason" open={draft?.initial?.freeform ? true : undefined}>
					<summary>Add your reasoning</summary>
					{reasoning}
				</details> : reasoning}
				<p id={`${id}-error`} className="questionnaire-error" aria-live="polite">
					{invalid && (trueFalse ? 'Place each claim under True or False.' : grouping ? 'Put at least two slips in your stack.' : 'Choose or enter an answer to continue.')}
				</p>
			</fieldset>
			{!consent && <div className="questionnaire-actions">
				{!item.required && <Button className="questionnaire-button questionnaire-button-ghost" variant="ghost" type="button" onClick={() => {
					setSkipped(true);
					section.current?.focus({ preventScroll: true });
				}}>Skip</Button>}
				<Button className="questionnaire-button questionnaire-button-ghost" variant="ghost" type="button" disabled={!canAskForHelp} onClick={() => onSubmit([{ name: item.name, values: [], help: 'hint' }])}>Hint</Button>
				<Button className="questionnaire-button questionnaire-button-ghost" variant="ghost" type="button" disabled={!canAskForHelp} onClick={() => onSubmit([{ name: item.name, values: [], help: 'unknown' }])}>I don't know</Button>
				{moreOptions}
				<Button className="questionnaire-button questionnaire-button-primary" type="submit">{definition.submitLabel}</Button>
			</div>}
		</form>
	);
}
