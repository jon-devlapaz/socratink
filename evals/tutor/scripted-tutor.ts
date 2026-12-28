import { createServer } from 'node:http';
import type { ModelConfig } from '../../src/server/durable/contract.ts';

/** A model on this machine that says what it is told, for the chat a scenario plays before its scored turns. The engine stores that
 * chat as it stores any other. A map or grade call gets a skip, so nothing in it is drawn or graded. */
export async function openScriptedTutor(): Promise<{ config: ModelConfig; say: (words: string) => void; close: () => Promise<void> }> {
	let words = '';
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const { messages } = JSON.parse(body) as { messages: { content: unknown }[] };
		const judging = messages.length === 1 && /"?You (?:plan|grade)/u.test(JSON.stringify(messages[0]!.content));
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta: object, finish_reason: string | null = null) =>
			response.write(`data: ${JSON.stringify({ id: 'scripted', model: 'scripted', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		emit({ role: 'assistant', content: judging ? '{"skip": true}' : words });
		emit({}, 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const address = server.address();
	if (!address || typeof address === 'string') throw new Error('The scripted tutor has no port.');
	return { config: { provider: 'jon-local', modelId: 'scripted', apiKey: 'scripted', baseUrl: `http://127.0.0.1:${address.port}/v1`, contextWindow: 128_000, maxTokens: 4096 },
		say: (next) => { words = next; },
		close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}
