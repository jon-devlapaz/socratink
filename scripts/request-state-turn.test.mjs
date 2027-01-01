import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RequestStateTurn } from '../src/ui/chat-request-view.tsx';
import { ChatRequestCoordinator } from '../src/ui/client/conversation.ts';

// Swarm fault 6 (2026-12-17, Astra level-set 2026-12-18): a reload with a reply still on its way said "Connection
// lost", though nothing was lost and Reconnect shows the reply. A restored request says what is true.
describe('the request turn after a reload', () => {
	it('names a restored reply as on its way, and a dropped one as a lost connection', () => {
		const label = (state) => renderToStaticMarkup(createElement(RequestStateTurn, { state, onAction: () => {} }))
			.match(/class="turn-label">([^<]*)</u)[1];
		const restored = new ChatRequestCoordinator().hydrate('Hello', 'sub-1');
		assert.equal(label(restored), 'Reply on its way');
		assert.equal(label({ kind: 'recovery', text: 'Hello', detail: 'Your message may still be on its way. Reconnect before you send it again.' }), 'Connection lost');
	});
});

// Visual review 2027-01-01: a failed reply said so three ways (label, grey well, key). It is one quiet line now.
describe('a failed reply', () => {
	const html = (detail) => renderToStaticMarkup(createElement(RequestStateTurn, { state: { kind: 'terminal', text: 'Hello', outcome: 'failed', detail }, onAction: () => {} }));
	it('is one line that says the words are saved, with no label', () => {
		const markup = html('Your message is saved. Try again.');
		assert.doesNotMatch(markup, /turn-label/u);
		assert.match(markup, /<p>Socratink didn’t answer\. Your words are saved\.<\/p>/u);
		assert.match(markup, />Send again</u);
	});
	it('keeps a detail that tells the learner what to do', () => {
		assert.match(html('Socratink finished without a reply. Send a shorter message or try again.'), /<p>Socratink finished without a reply\. Send a shorter message or try again\.<\/p>/u);
	});
});
