// The chat as the learner meets it, in a page with no browser: send, wait, stop, fail, reload, open the menu. Each of
// these broke once in the page while its parts passed their own tests (2026-08 to 2026-09). It shows no layout and no paint.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost', pretendToBeVisual: true });
const { window } = dom;
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
for (const key of Object.getOwnPropertyNames(window)) {
	if (/^(?:Event|CustomEvent|localStorage|sessionStorage)$/.test(key) || (/^[A-Z]/.test(key) && !(key in globalThis))) Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
}
for (const key of ['getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) globalThis[key] = window[key].bind(window);
// Every load here is this tab coming back, which is when unsent words come back too (chat-draft.ts).
window.sessionStorage.setItem('socratink-tab-left', '1');
let reduceMotion = true;
window.matchMedia = () => ({ matches: reduceMotion, addEventListener() {}, removeEventListener() {} });
globalThis.matchMedia = window.matchMedia;
window.HTMLElement.prototype.setPointerCapture = () => {};
window.HTMLElement.prototype.scrollIntoView = () => {};
const { createElement, act } = await import('react');
const { createRoot } = await import('react-dom/client');
const server = await createServer({ root: resolve('src/ui'), configFile: false, logLevel: 'error', cacheDir: new URL('../.cache/vite-chat-states', import.meta.url).pathname,
	resolve: { alias: { '@': resolve('src/ui') } }, server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom' });
after(async () => { await server.close(); window.close(); });
const { ChatPage } = await server.ssrLoadModule('/chat-page.tsx');
const { mountChatSurface } = await server.ssrLoadModule('/chat-surface.tsx');
const { appConfig } = await server.ssrLoadModule('/../config/app.config.ts');

const $ = (selector) => document.querySelector(selector);
const turn = () => $('#active-turn').textContent;
const press = (selector) => act(async () => { assert.ok($(selector) && !$(selector).disabled, `${selector} is there to press`); $(selector).click(); });
/** Waits for the page to get there, by turns of the event loop and not by the clock. */
async function until(done, what) {
	for (let turns = 0; turns < 2_000; turns += 1) {
		if (done()) return;
		await act(() => new Promise(setImmediate));
	}
	assert.fail(`${what}. The page shows: ${document.body.textContent}`);
}
async function write(selector, text) {
	const field = $(selector);
	Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(field, text);
	await act(async () => { field.dispatchEvent(new Event('input', { bubbles: true })); });
}
const sendKeys = (selector) => act(async () => { $(selector).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })); });

const said = (role, submissionId, text, card) => ({ role, submissionId, display: 'visible',
	parts: [{ type: 'text', text }, ...(card ? [{ type: 'data-questionnaire', data: card }] : [])] });
const card = { kind: 'question', submitLabel: 'Submit', items: [{ name: 'pull', prompt: 'What pulls on the ocean?', required: true, multiple: false,
	choices: [{ value: 'moon', label: 'The Moon' }, { value: 'wind', label: 'The wind' }], input: { label: 'Your reason' } }] };
const asked = () => ({ messages: [said('user', 's1', 'Why do tides happen?'), said('assistant', 's1', '', card)], settlements: [{ submissionId: 's1', outcome: 'completed' }] });

/** A server that keeps one conversation. `settle` ends the open reply; `refuse` answers the next sends with that status;
 * `silent` takes a send and never says so. */
function conversationServer(chat = { messages: [], settlements: [] }) {
	const streams = new Set();
	const sent = [];
	const event = () => new TextEncoder().encode(`data: ${JSON.stringify({ type: 'conversation-reset', snapshot: chat })}\n\n`);
	const fake = { chat, sent, refuse: 0, settle(outcome, text) {
		const { submissionId } = chat.messages.at(-1);
		if (text) chat.messages.push(said('assistant', submissionId, text));
		chat.settlements.push({ submissionId, outcome });
		for (const stream of streams) stream.enqueue(event());
	} };
	globalThis.fetch = async (url, options = {}) => {
		if (!String(url).startsWith(appConfig.chatAgentPath)) return Response.json({}, { status: 404 });
		if (String(url).endsWith('/events')) {
			let own;
			return new Response(new ReadableStream({ start(stream) { own = stream; streams.add(stream); stream.enqueue(event()); }, cancel() { streams.delete(own); } }));
		}
		if (String(url).endsWith('/abort')) { fake.settle('aborted'); return Response.json({ aborted: true }); }
		if (options.method !== 'POST') return Response.json(structuredClone(chat));
		if (fake.refuse) return Response.json({ error: { type: 'internal', message: 'Socratink is busy.' } }, { status: fake.refuse });
		const { body } = JSON.parse(options.body);
		sent.push(body);
		chat.messages.push(said('user', `s${sent.length + 1}`, body));
		if (fake.silent) return new Promise(() => {});
		return Response.json({ submissionId: `s${sent.length + 1}` });
	};
	return fake;
}

/** Opens the page on the server's conversation, as a load or a reload does. */
async function open(t, kind = 'guest') {
	localStorage.setItem(appConfig.chatConversationStorageKey, 'learner:chat');
	const root = createRoot($('#root'));
	const leave = () => act(async () => root.unmount());
	t.after(async () => { await leave(); localStorage.clear(); sessionStorage.clear(); });
	const startChat = async (onStartOverDisabledChange, onTranscriptChange) =>
		({ ...mountChatSurface({ userId: 'learner', aliases: [], onStartOverDisabledChange, onTranscriptChange }), user: { userId: 'learner', aliases: [], kind } });
	await act(async () => root.render(createElement(ChatPage, { startChat })));
	await until(() => !$('#menu-trigger').disabled, 'the page starts');
	return leave;
}

/** Answers the card on the screen with a choice and a reason, and waits for the send. */
async function answerCard(fake) {
	await until(() => $('.questionnaire'), 'the question shows');
	await press('[data-choice-for][value="moon"]');
	await write('[data-freeform-for]', 'It is close');
	assert.equal($('[data-choice-for][value="moon"]').getAttribute('aria-checked'), 'true', 'writing a reason keeps the choice');
	await press('.questionnaire [type="submit"]');
	await until(() => fake.sent.length === 1 && $('.turn.pending'), 'the answer is on its way');
}

test('a reload shows the conversation where it was, ready for the next message', async (t) => {
	conversationServer({ messages: [said('user', 's1', 'Why do tides happen?'), said('assistant', 's1', 'The Moon pulls the ocean.')], settlements: [{ submissionId: 's1', outcome: 'completed' }] });
	await open(t);
	await until(() => /The Moon pulls the ocean\./.test(turn()), 'the last reply shows after a reload');
	assert.match(turn(), /Why do tides happen\?/);
	assert.equal($('#message').disabled, false);
});

test('a choice and its reason both go with the answer, and the question stays in view, answered once', async (t) => {
	const fake = conversationServer(asked());
	await open(t);
	await answerCard(fake);
	assert.match(fake.sent[0], /The Moon[\s\S]*It is close/);
	assert.match(turn(), /What pulls on the ocean\?/, 'the question they answered is still on the screen');
	assert.equal(document.querySelectorAll('.questionnaire').length, 0, 'nothing on the screen still asks for that answer');
	assert.equal($('#message').disabled, true);
});

test('a second press while a reply is on its way sends nothing', async (t) => {
	const fake = conversationServer();
	await open(t);
	await until(() => !$('#message').disabled, 'the composer opens');
	await write('#message', 'Why do tides happen?');
	await sendKeys('#message');
	await until(() => $('.turn.pending'), 'the reply is on its way');
	await write('#message', 'Why do tides happen, again?');
	await sendKeys('#message');
	await act(async () => { $('#chat').requestSubmit(); });
	assert.deepEqual(fake.sent, ['Why do tides happen?']);
});

test('Stop frees a learner from a reply that hangs, and the wait keeps its place on the screen meanwhile', async (t) => {
	const fake = conversationServer(asked());
	await open(t);
	await answerCard(fake);
	const waiting = $('.turn.pending');
	const stops = [];
	const watch = new window.MutationObserver(() => { if ($('.composer-stop')?.disabled) stops.push($('.turn.pending')); });
	watch.observe(document.body, { subtree: true, childList: true, attributes: true });
	await press('.composer-stop');
	await until(() => !$('#message').disabled, 'the composer opens again');
	watch.disconnect();
	assert.ok(stops.length && stops.every((node) => node === waiting), 'pressing Stop does not start the wait over');
	assert.match(turn(), /You stopped this reply\./);
	assert.equal($('.request-action').textContent, 'Send again');
});

test('a message that was refused is still there to send', async (t) => {
	const fake = conversationServer();
	fake.refuse = 500;
	await open(t);
	await until(() => !$('#message').disabled, 'the composer opens');
	await write('#message', 'Why do tides happen?');
	await sendKeys('#message');
	await until(() => $('.request-state'), 'the page says it was not sent');
	fake.refuse = 0;
	await press('.request-action');
	await until(() => fake.sent.length, 'Send again sends it');
	assert.deepEqual(fake.sent, ['Why do tides happen?']);
});

test('a message the server took just before a reload is not back in the box to send twice', async (t) => {
	const fake = conversationServer();
	fake.silent = true;
	const leave = await open(t);
	await until(() => !$('#message').disabled, 'the composer opens');
	await write('#message', 'Why do tides happen?');
	await sendKeys('#message');
	await until(() => fake.sent.length, 'the message is on its way');
	await leave();
	fake.settle('completed', 'The Moon pulls the ocean.');
	await open(t);
	await until(() => /The Moon pulls the ocean\./.test(turn()) && !$('#message').disabled, 'the reply shows');
	assert.equal($('#message').value, '');
});

test('a reload while a reply is on its way waits for it, and shows it once', async (t) => {
	const fake = conversationServer({ messages: [said('user', 's1', 'Why do tides happen?'), said('assistant', 's1', 'The Moon')], settlements: [] });
	await open(t);
	await until(() => /Reply on its way/.test(turn()), 'the page says the reply is on its way');
	assert.doesNotMatch(turn(), /The Moon/, 'half a reply does not read as the whole one');
	assert.equal($('#message').disabled, true, 'nothing can be sent on top of it');
	fake.chat.messages.pop();
	fake.settle('completed', 'The Moon pulls the ocean.');
	await until(() => !$('#message').disabled, 'the reply ends the wait');
	assert.equal(turn().split('The Moon pulls the ocean.').length, 2);
});

test('Earlier steps opens at its first line, even from the end of a long chat', async (t) => {
	const steps = ['s1', 's2', 's3'];
	conversationServer({ messages: steps.flatMap((id) => [said('user', id, `Question ${id}`), said('assistant', id, `Reply ${id}`)]), settlements: steps.map((submissionId) => ({ submissionId, outcome: 'completed' })) });
	await open(t);
	await until(() => !$('#trail-toggle').hidden, 'the earlier steps are offered');
	$('.active-scroll').scrollTop = 400;
	await press('#trail-toggle');
	assert.equal($('#messages').hidden, false);
	assert.equal($('.active-scroll').scrollTop, 0);
});

test('a short pull on the top edge leaves the menu shut, a tap opens it, and a tap on its handle shuts it with Reduce Motion on', async (t) => {
	conversationServer();
	await open(t);
	const finger = (type, clientY) => act(async () => { $('#peek-handle').dispatchEvent(new window.MouseEvent(type, { bubbles: true, clientY, button: 0, detail: 1 })); });
	reduceMotion = false;
	t.after(() => { reduceMotion = true; });
	// Held still before it lifts, so the pull is short and not a flick. The browser sends the click after the lift.
	for (const [type, y] of [['pointerdown', 10], ['pointermove', 30], ['pointermove', 30], ['pointerup', 30], ['click', 30]]) await finger(type, y);
	assert.equal($('#menu-trigger').getAttribute('aria-expanded'), 'false');
	reduceMotion = true;
	for (const type of ['pointerdown', 'pointerup', 'click']) await finger(type, 10);
	assert.equal($('#menu-trigger').getAttribute('aria-expanded'), 'true');
	await press('#menu-handle');
	assert.equal($('#menu-trigger').getAttribute('aria-expanded'), 'false');
});

for (const [kind, words, href] of [['guest', 'Sign in', '/login.html'], ['registered', 'Sign out', '/api/session/logout']]) {
	test(`Settings offers a ${kind} learner ${words}`, async (t) => {
		conversationServer();
		await open(t, kind);
		await press('#settings-trigger');
		await until(() => $('#auth-link'), 'Settings opens');
		assert.deepEqual([$('#auth-link').textContent, $('#auth-link').getAttribute('href')], [words, href]);
	});
}
