import assert from 'node:assert/strict';
import test from 'node:test';
import { appConfig } from '../../src/config/app.config.ts';
import { learnerModel } from './learner-model.ts';

test('the learner is the tutor\'s own model unless SOCRATINK_LEARNER_MODEL names a Claude model with its key', () => {
	assert.deepEqual(learnerModel({}), {});
	assert.match(learnerModel({ SOCRATINK_LEARNER_MODEL: 'gpt-6.2-sol', ANTHROPIC_API_KEY: 'k' }).problem ?? '', /claude- model/);
	assert.match(learnerModel({ SOCRATINK_LEARNER_MODEL: 'claude-haiku-5-5' }).problem ?? '', /ANTHROPIC_API_KEY is not/);
	const { config } = learnerModel({ SOCRATINK_LEARNER_MODEL: ' claude-haiku-5-5 ', ANTHROPIC_API_KEY: 'anthropic-key' });
	assert.equal(config?.modelId, 'claude-haiku-5-5');
	assert.equal(config?.apiKey, 'anthropic-key');
	assert.equal(config?.baseUrl, appConfig.anthropicBaseUrl);
	assert.equal(config?.api, 'anthropic-messages');
	assert.equal(config?.reasoningEffort, 'low');
});
