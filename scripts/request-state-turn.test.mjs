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
		assert.equal(label({ kind: 'recovery', text: 'Hello', detail: 'Your words are safe here. They may already have been sent, so reconnect before you send them again.' }), 'Connection lost');
	});
});
