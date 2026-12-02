import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appConfig } from '../../config/app.config.ts';
import { observerModelId, observerUrl, teachingObserver } from './teaching-observer.ts';

const gateway = { provider: 'jon-local', modelId: appConfig.vercelAiGatewayModelId, apiKey: 'key', baseUrl: appConfig.vercelAiGatewayBaseUrl };
const reply = { learnerText: 'Why are there two tides?', assistantText: 'The Moon pulls the near side harder. Why might the far side bulge?' };

function answering(probabilities: Record<string, number> | undefined, status = 200) {
	const calls: { url: string; init: RequestInit }[] = [];
	const request = (async (url: string, init: RequestInit) => {
		calls.push({ url, init });
		const answer = probabilities ? { type: 'choice', choice: 'x', probabilities } : { type: 'refusal' };
		return new Response(JSON.stringify({ answers: { taught: answer } }), { status });
	}) as typeof fetch;
	return { calls, request };
}

describe('teachingObserver', () => {
	it('asks Jev on the gateway one typed question about the reply', async () => {
		const { calls, request } = answering({ question_or_feedback_only: 0.1, hint: 0.2, new_explanation: 0.7 });
		assert.equal(await teachingObserver(gateway, request)!(reply), true);
		assert.equal(calls[0]?.url, observerUrl);
		assert.equal(observerUrl, 'https://ai-gateway.vercel.sh/v4/ai/decision-model', 'the AI SDK gateway path; /v1/decision-model is a 404');
		const headers = calls[0]?.init.headers as Record<string, string>;
		assert.equal(headers['ai-model-id'], observerModelId);
		assert.equal(headers.authorization, 'Bearer key');
		assert.equal(headers['ai-gateway-auth-method'], 'api-key');
		const body = JSON.parse(String(calls[0]?.init.body));
		assert.deepEqual(body.stateParts, [{ type: 'json', value: { learner_message: reply.learnerText, tutor_reply: reply.assistantText } }]);
		assert.deepEqual(Object.keys(body.questions.taught.criteria), ['question_or_feedback_only', 'hint', 'new_explanation']);
	});

	it('says taught only when teaching is more likely than not', async () => {
		assert.equal(await teachingObserver(gateway, answering({ question_or_feedback_only: 0.6, hint: 0.3, new_explanation: 0.1 }).request)!(reply), false);
		assert.equal(await teachingObserver(gateway, answering({ question_or_feedback_only: 0.4, hint: 0.5, new_explanation: 0.1 }).request)!(reply), true);
	});

	it('lets the turn go on as before when the call fails or refuses', async () => {
		const reasons: string[] = [];
		const onError = (reason: string) => reasons.push(reason);
		assert.equal(await teachingObserver(gateway, answering({ new_explanation: 1 }, 403).request, onError)!(reply), false);
		assert.equal(await teachingObserver(gateway, answering(undefined).request, onError)!(reply), false);
		const thrown = (async () => { throw new TypeError('offline'); }) as typeof fetch;
		assert.equal(await teachingObserver(gateway, thrown, onError)!(reply), false);
		assert.deepEqual(reasons, ['HTTP 403', 'refused', 'TypeError']);
	});

	it('stays off for a route that is not the gateway, so learner text never leaves that route', () => {
		assert.equal(teachingObserver({ ...gateway, baseUrl: 'http://127.0.0.1:1/v1' }), undefined);
		assert.equal(teachingObserver({ ...gateway, apiKey: undefined }), undefined);
	});
});
