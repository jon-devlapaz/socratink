// What a paid run costs, counted from tokens, and the limit it may not pass.

type Usage = { input: number; output: number; cacheRead?: number; cacheWrite?: number };

/** Dollars per million tokens, `cached` for input read from the cache, from the public price pages on 2026-12-28. Sol's is from
 * price trackers, which agree on $2, $10 and $0.10 cached, not from OpenAI's own page, so a fifth is added and more on cached input. */
export const prices: Record<string, { input: number; output: number; cached: number }> = {
	'claude-haiku-5-5': { input: 0.1, output: 0.5, cached: 0.1 }, 'claude-sonnet-5-5': { input: 2, output: 10, cached: 0.1 }, 'claude-sonnet-5-6': { input: 2, output: 10, cached: 0.1 },
	'claude-opus-5-5': { input: 4, output: 20, cached: 0.2 }, 'claude-opus-5-6': { input: 4, output: 20, cached: 0.2 }, 'claude-fable-5-2': { input: 8, output: 40, cached: 0.2 },
	'gpt-6.2-sol': { input: 2.4, output: 12, cached: 0.24 },
};

/** Input written to the cache costs a quarter more. A model with no price has no cost to count, so it is refused. */
export function dollars(model: string, { input, output, cacheRead = 0, cacheWrite = 0 }: Usage): number {
	const price = prices[model];
	if (!price) throw new Error(`No price is known for ${model}.`);
	if (![input, output, cacheRead, cacheWrite].every((count) => Number.isFinite(count) && count >= 0)) throw new Error(`${model} reported no usable token count.`);
	return (cacheRead * price.cached + (input + cacheWrite * 1.25) * price.input + output * price.output) / 1_000_000;
}

/** The most one call can cost: two characters a token for its prompt, about twice the tokens
 * English prose has (an assumption, not a proof), and the longest reply the request allows. */
export const callBound = (model: string, prompt: string, maxTokens: number) => dollars(model, { input: 0, cacheWrite: prompt.length / 2, output: maxTokens });

/** The most one probe can cost (modelRouteProblem in credential.ts): a short prompt, and at most 1,024 tokens of reply. */
export const probeBound = (model: string) => dollars(model, { input: 1000, output: 1024 });

export class LimitReached extends Error {}

/** Whether the provider refused a call before it began, for a rate limit, a full service or a bad request, so nothing was billed.
 * Its reason then opens with that status. A call that broke later, or timed out, may be billed. */
export const turnedAway = (reason: string) => /(?:^|\(error: )(?:\S+ API error \()?(?:400|401|403|404|413|429|529)\b/u.test(reason);

/** Holds money before work starts, so work in flight counts too. `settle` replaces the hold with the real cost. Work that ends
 * with no known cost keeps its whole hold. */
export function budget(limit: number) {
	let spent = 0;
	let held = 0;
	let refused = false;
	return {
		spent: () => spent,
		/** Whether any work was refused, so what was measured is incomplete. */
		refused: () => refused,
		reserve(amount: number): (actual?: number) => void {
			if (spent + held + amount > limit) {
				refused = true;
				throw new LimitReached(`The run reached its limit of $${limit}.`);
			}
			held += amount;
			let open = true;
			return (actual = amount) => {
				if (!open) return;
				open = false;
				held -= amount;
				spent += actual;
			};
		},
	};
}

/** How a call ended: with a reply, refused by the provider before it began, or broken in a way that may be billed. */
export type CallEnd = 'answered' | 'refused' | 'broken';

/** The money of one tutor process, whose calls start inside the app's own engine. `gate` wraps fetch: no request leaves unless the
 * most it can cost still fits. `ended` does not say which call ended, so it settles the hold that leaves the most counted: the smallest of
 * that model for a known cost, and the largest for a cost nobody knows. A call that
 * never reports its end keeps its hold, and `spent` counts it. */
export function callLedger(limit: number) {
	const spend = budget(limit);
	const open: { model: string; most: number; settle: (actual?: number) => void }[] = [];
	const hold = (model: string, most: number) => { open.push({ model, most, settle: spend.reserve(most) }); };
	return {
		hold,
		refused: spend.refused,
		spent: () => spend.spent() + open.reduce((sum, { most }) => sum + most, 0),
		gate: (request: typeof fetch): typeof fetch => async (input, init) => {
			if ((input instanceof Request && input.body) || (init?.body && typeof init.body !== 'string')) throw new Error("A request whose body can't be read was stopped.");
			if (typeof init?.body === 'string' && /"(?:messages|input)"/u.test(init.body)) {
				const body = JSON.parse(init.body) as { model?: unknown; max_tokens?: unknown; max_output_tokens?: unknown };
				const most = body.max_tokens ?? body.max_output_tokens;
				if (typeof body.model !== 'string' || typeof most !== 'number') throw new Error('A model request with no model or no reply limit was stopped.');
				hold(body.model, callBound(body.model, init.body, most));
			}
			return request(input, init);
		},
		ended(model: string, usage: Usage, end: CallEnd) {
			const known = end === 'refused' || (end === 'answered' && reported(usage));
			const own = open.filter((call) => call.model === model).sort((a, b) => known ? a.most - b.most : b.most - a.most)[0];
			if (!own) return;
			open.splice(open.indexOf(own), 1);
			own.settle(end === 'refused' ? 0 : known ? dollars(model, usage) : undefined);
		},
	};
}

/** Whether a reply says what it used. An adapter starts every count at zero, so a reply with none is a cost nobody knows. */
const reported = ({ input, output, cacheRead = 0, cacheWrite = 0 }: Usage) => input + cacheRead + cacheWrite > 0 && output > 0;

/** Holds the most a call can cost, asks, and settles from the reply. A call that fails keeps its whole hold, unless the provider
 * turned it away. Ten failures in a row that may be billed end the work, so a model that only times out can't use up the limit. */
export function paying<Reply>(spend: ReturnType<typeof budget>, model: string, maxTokens: number, ask: (prompt: string) => Promise<Reply & { usage: Usage }>) {
	let failing = 0;
	return async (prompt: string) => {
		if (failing >= 10) throw new LimitReached(`${model} failed ten times in a row.`);
		const settle = spend.reserve(callBound(model, prompt, maxTokens));
		try {
			const reply = await ask(prompt);
			if (!reported(reply.usage)) throw new Error(`${model} reported no usable token count.`);
			settle(dollars(model, reply.usage));
			if (failing < 10) failing = 0;
			return reply;
		} catch (error) {
			const free = turnedAway((error as Error).message);
			settle(free ? 0 : undefined);
			if (!free) failing += 1;
			throw error;
		}
	};
}
