import type { Hono } from 'hono';
import { learnerMessageLengthError } from '../../config/chat-message.ts';
import { isCardAnswer, isCardHelpAction } from '../../questionnaire.ts';
import { InvalidCardActionError } from './card-hint.ts';
import type { Engine, ModelSelection } from './contract.ts';
import { ConversationMovedError, DurableBusyError, DueLookupError, OpeningChangedError } from './engine.ts';
import { conversationEvents } from './browser-sse.ts';
import { project } from './browser-projection.ts';
import { isLearnerPage, maxGoalLineLength } from '../../config/chat-wire.ts';
import { isTutor, type Tutor } from '../../config/chat-model.ts';
import { InferenceUnavailableError } from '../../inference/index.ts';

export function mountBrowserBridge(app: Hono, engine: Engine, select: (tutor?: Tutor) => Promise<ModelSelection>) {
	const path = '/:id';
	app.post(path, async (c) => {
		const message = await c.req.json().catch(() => null);
		if (message?.kind !== 'user' || typeof message.body !== 'string' || !message.body.trim()) {
			return c.json({ error: { type: 'invalid_message', message: 'A learner message is required.' } }, 400);
		}
		if (message.cardHelp !== undefined && !isCardHelpAction(message.cardHelp)) {
			return c.json({ error: { type: 'invalid_message', message: 'Unknown question card action.' } }, 400);
		}
		// A help press asks for help instead of answering, so it never carries an answer.
		if (message.cardAnswer !== undefined && (!isCardAnswer(message.cardAnswer) || message.cardHelp !== undefined)) {
			return c.json({ error: { type: 'invalid_message', message: 'Unknown question card answer.' } }, 400);
		}
		if (message.tutor !== undefined && !isTutor(message.tutor)) {
			return c.json({ error: { type: 'invalid_message', message: 'Unknown tutor.' } }, 400);
		}
		if (message.shown !== undefined && (typeof message.shown !== 'string' || message.shown.length > 4_000)) {
			return c.json({ error: { type: 'invalid_message', message: 'Unknown opening question.' } }, 400);
		}
		if (message.shownReading !== undefined && (typeof message.shownReading !== 'string' || message.shown === undefined || message.shownReading.length > 500)) {
			return c.json({ error: { type: 'invalid_message', message: 'Unknown opening reading.' } }, 400);
		}
		if (message.page !== undefined && !isLearnerPage(message.page)) {
			return c.json({ error: { type: 'invalid_message', message: 'Socratink can’t read that page. Take it out, or add a shorter part of it.' } }, 400);
		}
		if (message.goalLine !== undefined && (typeof message.goalLine !== 'string' || !message.goalLine || message.goalLine.length > maxGoalLineLength)) {
			return c.json({ error: { type: 'invalid_message', message: 'Unknown goal line.' } }, 400);
		}
		if (message.after !== undefined && (typeof message.after !== 'string' || !/^\d*$/.test(message.after))) {
			return c.json({ error: { type: 'invalid_message', message: 'Unknown last message.' } }, 400);
		}
		const rest: [] | [string] | [string | undefined, string] = message.after !== undefined ? [message.goalLine, message.after]
			: message.goalLine === undefined ? [] : [message.goalLine];
		const lengthError = learnerMessageLengthError(message.body);
		if (lengthError) return c.json({ error: { type: 'invalid_message', message: lengthError } }, 400);
		const id = c.req.param('id');
		const before = await engine.snapshot(id);
		if (before.submissions.some((s) => !s.outcome)) return c.json({ error: { type: 'busy', message: 'This conversation has pending work.' } }, 409);
		if (message.page && before.submissions.some((s) => s.outcome === 'completed')) {
			return c.json({ error: { type: 'page_too_late', message: 'This chat has already begun, so your page can’t go with it. You can send your message without it.' } }, 400);
		}
		let submissionId: string;
		try {
			const selected = await select(message.tutor);
			submissionId = await engine.submit(id, message.body, selected, message.cardHelp, message.cardAnswer, message.shown, message.shownReading, message.page, ...rest);
		} catch (error) {
			if (error instanceof InferenceUnavailableError) {
				return c.json({ error: { type: 'inference_unconfigured', message: 'Socratink can’t reply right now. Try again later.' } }, 503);
			}
			if (error instanceof InvalidCardActionError) {
				return c.json({ error: { type: 'invalid_card_action', message: error.message } }, 409);
			}
			if (error instanceof DueLookupError) {
				return c.json({ error: { type: 'due_lookup_failed', message: error.message } }, 503);
			}
			if (error instanceof OpeningChangedError) {
				return c.json({ error: { type: 'opening_changed', message: error.message } }, 409);
			}
			if (error instanceof ConversationMovedError) {
				return c.json({ error: { type: 'moved_on', message: error.message } }, 409);
			}
			if (error instanceof DurableBusyError) {
				return c.json({ error: { type: 'busy', message: 'This conversation has pending work.' } }, 409);
			}
			throw error;
		}
		return c.json({ submissionId }, 202);
	});
	app.post(`${path}/abort`, async (c) => {
		// Cancel names the reply it means. Without that, a late Cancel from one tab
		// could stop a reply that another tab started in the same conversation.
		const submissionId = (await c.req.json().catch(() => null))?.submissionId;
		if (typeof submissionId !== 'string' || !/^\d+$/.test(submissionId)) {
			return c.json({ error: { type: 'invalid_abort', message: 'Cancel needs the id of the reply to stop.' } }, 400);
		}
		return c.json({ aborted: await engine.abort(c.req.param('id'), submissionId) });
	});
	app.get(`${path}/events`, (c) => new Response(conversationEvents(engine, c.req.param('id'), c.req.raw.signal), {
		headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' },
	}));
	app.get(path, async (c) => {
		const snapshot = project(c.req.param('id'), await engine.snapshot(c.req.param('id')));
		c.header('Cache-Control', 'no-store');
		return c.json(snapshot);
	});
}
