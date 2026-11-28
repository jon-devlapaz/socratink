import type { Hono } from 'hono';
import { isSendId } from '../../config/chat-wire.ts';
import { learnerMessageLengthError } from '../../config/chat-message.ts';
import { isCardAnswer, isCardHelpAction } from '../../questionnaire.ts';
import { InvalidCardActionError } from './card-hint.ts';
import type { Engine, ModelSelection } from './contract.ts';
import { AdmissionPendingError, DurableBusyError } from './engine.ts';
import { conversationEvents } from './browser-sse.ts';
import { project } from './browser-projection.ts';
import { InferenceUnavailableError } from '../../inference/index.ts';

class GuestTurnRefused extends Error {}

export function mountBrowserBridge(app: Hono, engine: Engine, select: () => Promise<ModelSelection>) {
	const path = '/:id';
	app.post(path, async (c) => {
		const message = await c.req.json().catch(() => null);
		const id = c.req.param('id');
		const sendId = isSendId(message?.sendId) ? message.sendId : undefined;
		if (message?.sendId !== undefined && !sendId || message?.kind === 'recover_send' && !sendId) {
			return c.json({ error: { type: 'invalid_message', message: 'This send needs a valid ID.' } }, 400);
		}
		if (message?.kind === 'recover_send' && sendId) {
			c.header('Cache-Control', 'no-store');
			const submissionId = await engine.findSend(id, sendId);
			return submissionId ? c.json({ submissionId })
				: c.json({ error: { type: 'send_unconfirmed', message: 'The server has not confirmed this send.' } }, 404);
		}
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
		const lengthError = learnerMessageLengthError(message.body);
		if (lengthError) return c.json({ error: { type: 'invalid_message', message: lengthError } }, 400);
		let replay = Boolean(sendId);
		const refusal = c.get('guestTurnRefusal');
		try {
			const submissionId = await engine.submit(id, message.body, async () => {
				if (refusal) throw new GuestTurnRefused();
				replay = false;
				return select();
			}, message.cardHelp, sendId, message.cardAnswer);
			return c.json({ submissionId }, replay ? 200 : 202);
		} catch (error) {
			if (error instanceof GuestTurnRefused && refusal) return c.json({ error: refusal }, 403);
			if (error instanceof AdmissionPendingError) {
				return c.json({ error: { type: 'admission_pending', message: 'The server has not confirmed this send.' } }, 409);
			}
			if (error instanceof InferenceUnavailableError) {
				return c.json({ error: { type: 'inference_unconfigured', message: 'No model provider is set up yet. Please try again later.' } }, 503);
			}
			if (error instanceof InvalidCardActionError) {
				return c.json({ error: { type: 'invalid_card_action', message: error.message } }, 409);
			}
			if (error instanceof DurableBusyError) {
				return c.json({ error: { type: 'busy', message: 'This conversation has pending work.' } }, 409);
			}
			throw error;
		}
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
