import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appConfig } from '../config/app.config.ts';
import type { ChatModel } from '../config/chat-model.ts';
import type { EngineOptions } from '../server/durable/contract.ts';
import { appInference, createInference, InferenceUnavailableError, modelConfig } from './index.ts';
import { resolveBaselineModel, resolveChatModel } from './operator.ts';

const local: ChatModel = {
	providerId: 'jon-local', modelId: 'auto', baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'operator-key',
	reasoning: true, contextWindow: 204800, maxTokens: 131100,
};
const resolved = {
	provider: 'jon-local', modelId: 'auto', baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'operator-key',
	reasoning: true, contextWindow: 204800, maxTokens: 131100,
};

describe('operatorStatus', () => {
	it('a local operator', () => {
		assert.deepEqual(createInference({ operator: () => local }).operatorStatus(), { state: 'ready', route: 'local' });
	});
	it('a gateway operator', () => {
		const routes = createInference({ operator: () => ({ ...local, baseUrl: appConfig.vercelAiGatewayBaseUrl }) });
		assert.deepEqual(routes.operatorStatus(), { state: 'ready', route: 'gateway' });
	});
	it('an unconfigured operator', () => {
		assert.deepEqual(createInference({ operator: () => undefined }).operatorStatus(), { state: 'unconfigured' });
	});
});

describe('selection', () => {
	it('an unconfigured operator', async () => {
		await assert.rejects(createInference({ operator: () => undefined }).selection(), InferenceUnavailableError);
	});
});

describe('resolveModel', () => {
	for (const user of ['guest', 'registered', 'alias']) {
		it(`a conversation owned by ${user}`, async () => {
			const routes = createInference({ operator: () => local });
			assert.deepEqual(await routes.resolveModel(`${user}:conversation`), resolved);
		});
	}
	it('a conversation without a learner', async () => {
		const routes = createInference({ operator: () => local });
		await assert.rejects(routes.resolveModel('unowned'), { message: 'Conversation must belong to a learner.' });
	});
	for (const selection of [
		{ provider: 'openai', modelId: 'gpt-5-nano' }, { provider: 'openai', modelId: 'gpt-5-mini' },
		{ provider: 'openrouter', modelId: 'openai/gpt-5' }, { provider: 'jon-local', modelId: 'old-model' },
	]) {
		it(`a saved ${selection.provider}/${selection.modelId} selection`, async () => {
			const resolve: EngineOptions['resolveModel'] = createInference({ operator: () => local }).resolveModel;
			assert.deepEqual(await resolve('learner:conversation', selection), resolved);
		});
	}
	it('a saved selection when the provider is unconfigured', async () => {
		const resolve: EngineOptions['resolveModel'] = createInference({ operator: () => undefined }).resolveModel;
		await assert.rejects(resolve('learner:conversation', { provider: 'openai', modelId: 'gpt-5-nano' }), InferenceUnavailableError);
	});
	it('new settings between two generations', async () => {
		let operator = local;
		const routes = createInference({ operator: () => operator });
		assert.deepEqual(await routes.resolveModel('learner:conversation'), resolved);
		operator = { ...local, apiKey: 'rotated-key', modelId: 'new-model' };
		assert.deepEqual(await routes.resolveModel('learner:conversation'), { ...resolved, apiKey: 'rotated-key', modelId: 'new-model' });
		assert.deepEqual(await routes.selection(), { provider: 'jon-local', modelId: 'new-model' });
	});
});

describe('the tutor model setting', () => {
	const hosted = { VERCEL: '1', AI_GATEWAY_API_KEY: 'gateway-key' };
	it('unset, a hosted deploy keeps the gateway model', () => {
		const operator = resolveChatModel({ ...hosted, JON_LOCAL_API_KEY: 'openai-key' });
		assert.equal(operator?.baseUrl, appConfig.vercelAiGatewayBaseUrl);
		assert.equal(operator?.modelId, appConfig.vercelAiGatewayModelId);
		assert.equal(operator?.api, undefined);
	});
	it('set, the named model is called at OpenAI through the Responses API with low effort', () => {
		const operator = resolveChatModel({ ...hosted, JON_LOCAL_API_KEY: 'openai-key', SOCRATINK_TUTOR_MODEL: ' tutor-model ' });
		assert.deepEqual(operator, { providerId: 'jon-local', baseUrl: appConfig.openAiBaseUrl, modelId: 'tutor-model', apiKey: 'openai-key',
			api: 'openai-responses', reasoningEffort: 'low', reasoning: true, contextWindow: 204800, maxTokens: 16000 });
		assert(operator);
		assert.equal(modelConfig(operator).api, 'openai-responses');
		assert.equal(modelConfig(operator).reasoningEffort, 'low');
		assert.deepEqual(createInference({ operator: () => operator }).operatorStatus(), { state: 'ready', route: 'openai' });
	});
	it('set, a known effort is kept and an unknown one becomes low', () => {
		const effort = (value: string) => resolveChatModel({ JON_LOCAL_API_KEY: 'openai-key', SOCRATINK_TUTOR_MODEL: 'tutor-model',
			SOCRATINK_TUTOR_EFFORT: value })?.reasoningEffort;
		assert.equal(effort('medium'), 'medium');
		assert.equal(effort('extreme'), 'low');
	});
	it('set without the key, there is no model and no fall back to the gateway', () => {
		assert.equal(resolveChatModel({ ...hosted, SOCRATINK_TUTOR_MODEL: 'tutor-model' }), undefined);
	});
	it('a claude- model is called at Anthropic with its own key, low effort, and no fall back', () => {
		const operator = resolveChatModel({ ...hosted, JON_LOCAL_API_KEY: 'openai-key', ANTHROPIC_API_KEY: 'anthropic-key', SOCRATINK_TUTOR_MODEL: 'claude-sonnet-5-5' });
		assert.deepEqual(operator, { providerId: 'jon-local', baseUrl: appConfig.anthropicBaseUrl, modelId: 'claude-sonnet-5-5', apiKey: 'anthropic-key',
			api: 'anthropic-messages', reasoningEffort: 'low', reasoning: true, contextWindow: 204800, maxTokens: 16000 });
		assert(operator);
		assert.equal(modelConfig(operator).api, 'anthropic-messages');
		assert.deepEqual(createInference({ operator: () => operator }).operatorStatus(), { state: 'ready', route: 'anthropic' });
		assert.equal(resolveChatModel({ ...hosted, JON_LOCAL_API_KEY: 'openai-key', SOCRATINK_TUTOR_MODEL: 'claude-sonnet-5-5' }), undefined,
			'the OpenAI key is never sent to Anthropic');
	});
});

describe('two tutors side by side', () => {
	const hosted = { VERCEL: '1', AI_GATEWAY_API_KEY: 'gateway-key', JON_LOCAL_API_KEY: 'openai-key' };
	const environment = { ...hosted, SOCRATINK_TUTOR_MODEL: 'tutor-model' };
	const routes = createInference({ operator: () => resolveChatModel(environment), baseline: () => resolveBaselineModel(environment) });

	it('the baseline is the model the setting replaced, and there is none while the setting is unset', () => {
		assert.equal(resolveBaselineModel(environment)?.modelId, appConfig.vercelAiGatewayModelId);
		assert.equal(resolveBaselineModel(hosted), undefined);
		assert.equal(routes.hasBaseline(), true);
		assert.equal(createInference({ operator: () => resolveChatModel(hosted), baseline: () => resolveBaselineModel(hosted) }).hasBaseline(), false);
	});
	it('tutor "a" or no choice selects the setting\'s model, and tutor "b" the baseline', async () => {
		assert.equal((await routes.selection()).modelId, 'tutor-model');
		assert.equal((await routes.selection('a')).modelId, 'tutor-model');
		assert.equal((await routes.selection('b')).modelId, appConfig.vercelAiGatewayModelId);
	});
	it('a stored "b" selection is sent to the baseline route with its own key, and "a" to OpenAI', async () => {
		const b = await routes.resolveModel('learner:conversation', await routes.selection('b'));
		assert.equal(b.baseUrl, appConfig.vercelAiGatewayBaseUrl);
		assert.equal(b.apiKey, 'gateway-key');
		assert.equal(b.api, undefined);
		const a = await routes.resolveModel('learner:conversation', await routes.selection('a'));
		assert.equal(a.baseUrl, appConfig.openAiBaseUrl);
		assert.equal(a.api, 'openai-responses');
	});
	it('a selection that names neither tutor gets the setting\'s model, never a model of the sender\'s choosing', async () => {
		const other = await routes.resolveModel('learner:conversation', { provider: 'jon-local', modelId: 'some-other-model' });
		assert.equal(other.modelId, 'tutor-model');
	});
	it('with no baseline, tutor "b" is the one tutor there is', async () => {
		const single = createInference({ operator: () => resolveChatModel(hosted), baseline: () => resolveBaselineModel(hosted) });
		assert.equal((await single.selection('b')).modelId, appConfig.vercelAiGatewayModelId);
	});
});

describe('the app route (#261)', () => {
	it('sends learner text only to the operator model, even when a request asks for tutor "b"', async () => {
		const environment = { VERCEL: '1', AI_GATEWAY_API_KEY: 'gateway-synthetic', SOCRATINK_TUTOR_MODEL: 'gpt-6.2-sol', JON_LOCAL_API_KEY: 'openai-synthetic' };
		const app = appInference(environment);
		assert.equal(app.hasBaseline(), false);
		const asked = await app.selection('b');
		assert.deepEqual(asked, { provider: resolveChatModel(environment)!.providerId, modelId: 'gpt-6.2-sol' });
		const stored = await app.resolveModel('learner:one', { provider: resolveChatModel(environment)!.providerId, modelId: appConfig.vercelAiGatewayModelId });
		assert.equal(stored.modelId, 'gpt-6.2-sol');
		assert.equal(stored.baseUrl, appConfig.openAiBaseUrl);
	});
});

describe('the second tutor in Settings (Jon, 2026-12-15)', () => {
	const environment = { VERCEL: '1', AI_GATEWAY_API_KEY: 'gateway-synthetic', SOCRATINK_TUTOR_MODEL: 'claude-sonnet-5-5', ANTHROPIC_API_KEY: 'anthropic-synthetic',
		SOCRATINK_TUTOR_MODEL_B: 'gpt-6.2-sol', JON_LOCAL_API_KEY: 'openai-synthetic' };
	it('tutor "b" names SOCRATINK_TUTOR_MODEL_B, called with its own key, and both model ids are listed', async () => {
		const app = appInference(environment);
		assert.deepEqual(app.tutorModels(), ['claude-sonnet-5-5', 'gpt-6.2-sol']);
		const b = await app.resolveModel('learner:one', await app.selection('b'));
		assert.equal(b.modelId, 'gpt-6.2-sol');
		assert.equal(b.baseUrl, appConfig.openAiBaseUrl);
		assert.equal(b.apiKey, 'openai-synthetic');
		const a = await app.resolveModel('learner:one', await app.selection('a'));
		assert.equal(a.modelId, 'claude-sonnet-5-5');
		assert.equal(a.apiKey, 'anthropic-synthetic');
	});
	it('the gateway is never a second tutor, and a second tutor without its key is not offered', () => {
		assert.equal(appInference({ ...environment, SOCRATINK_TUTOR_MODEL_B: undefined }).tutorModels(), undefined);
		assert.equal(appInference({ ...environment, JON_LOCAL_API_KEY: undefined }).tutorModels(), undefined);
		assert.equal(appInference({ ...environment, SOCRATINK_TUTOR_MODEL_B: 'claude-sonnet-5-5' }).tutorModels(), undefined, 'the same model twice is one tutor');
	});
});

describe('a model of its own for the grader and the map drafter', () => {
	const environment = { VERCEL: '1', SOCRATINK_TUTOR_MODEL: 'claude-sonnet-5-5', SOCRATINK_TUTOR_MODEL_B: 'claude-opus-5-6', ANTHROPIC_API_KEY: 'anthropic-synthetic' };
	const ask = async (extra: object, role?: 'grader' | 'drafter' | 'room', tutor?: 'b') => {
		const app = appInference({ ...environment, ...extra });
		const { modelId, reasoningEffort } = await app.resolveModel('learner:one', await app.selection(tutor), role);
		return `${modelId}@${reasoningEffort}`;
	};
	it('with nothing set, every job runs on the conversation\'s model, as before', async () => {
		for (const role of [undefined, 'grader', 'drafter'] as const) {
			assert.equal(await ask({}, role), 'claude-sonnet-5-5@low');
			assert.equal(await ask({}, role, 'b'), 'claude-opus-5-6@low');
		}
	});
	it('a grader model moves the grader alone, whichever tutor the learner picked', async () => {
		const own = { SOCRATINK_GRADER_MODEL: 'claude-opus-5-5', SOCRATINK_GRADER_EFFORT: 'high' };
		assert.equal(await ask(own, 'grader'), 'claude-opus-5-5@high');
		assert.equal(await ask(own, 'grader', 'b'), 'claude-opus-5-5@high');
		assert.equal(await ask(own), 'claude-sonnet-5-5@low');
		assert.equal(await ask(own, 'drafter'), 'claude-sonnet-5-5@low');
	});
	it('the room tutor has its own model at the tutor\'s effort, whichever tutor the learner picked', async () => {
		const own = { SOCRATINK_ROOM_TUTOR_MODEL: 'claude-opus-5-6' };
		assert.equal(await ask(own, 'room'), 'claude-opus-5-6@low');
		assert.equal(await ask(own, 'room', 'b'), 'claude-opus-5-6@low');
		assert.equal(await ask(own, 'grader'), 'claude-sonnet-5-5@low');
		assert.equal(await ask(own), 'claude-sonnet-5-5@low');
	});
	it('an effort alone keeps the tutor\'s model', async () => {
		assert.equal(await ask({ SOCRATINK_DRAFTER_EFFORT: 'medium' }, 'drafter'), 'claude-sonnet-5-5@medium');
	});
	it('a job whose model has no key stops, and never quietly runs on the tutor\'s', async () => {
		await assert.rejects(ask({ SOCRATINK_GRADER_MODEL: 'gpt-6.2-sol' }, 'grader'), InferenceUnavailableError);
		await assert.rejects(ask({ SOCRATINK_ROOM_TUTOR_MODEL: 'gpt-6.2-sol' }, 'room'), InferenceUnavailableError);
	});
});
