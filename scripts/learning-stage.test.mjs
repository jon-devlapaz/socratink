import assert from 'node:assert/strict';
import test from 'node:test';
import { learningStage, showLearningStage, showRoomCleared } from '../src/ui/learning-stage.ts';

const you = { role: 'You', text: 'tides?' };
const asks = { role: 'Assistant', text: 'What pulls on the sea?' };
const reply = (kind) => ({ role: 'Assistant', text: 'Here is how it works.', reveal: { kind } });

test('no tint before the first reply', () => {
	assert.equal(learningStage([]), undefined);
	assert.equal(learningStage([you]), undefined);
});

test('a reply that asks, or only hints, leaves the learner thinking', () => {
	assert.equal(learningStage([you, asks]), 'asking');
	assert.equal(learningStage([you, reply('hint')]), 'asking');
});

test('a reply that reveals material is teaching', () => {
	for (const kind of ['worked_example', 'partial', 'full_answer']) {
		assert.equal(learningStage([you, reply(kind)]), 'taught');
	}
});

test('the latest reply sets the stage, also while the learner answers it', () => {
	assert.equal(learningStage([you, reply('full_answer'), you, asks]), 'asking');
	assert.equal(learningStage([you, asks, you, reply('partial'), you]), 'taught');
	assert.equal(learningStage([you, reply('partial'), { role: 'Error', text: 'failed' }]), 'taught');
});

test('the stage mark is set and cleared on the root', () => {
	const root = { dataset: {} };
	showLearningStage(root, 'taught');
	assert.equal(root.dataset.stage, 'taught');
	showLearningStage(root, undefined);
	assert.equal('stage' in root.dataset, false);
});

test('a cleared room shows for a moment, and ends early when asked', (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const root = { dataset: {} };
	showRoomCleared(root);
	assert.equal(root.dataset.roomCleared, '');
	t.mock.timers.tick(6000);
	assert.equal('roomCleared' in root.dataset, false);
	const end = showRoomCleared(root);
	end();
	assert.equal('roomCleared' in root.dataset, false);
});
