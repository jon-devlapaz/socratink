// What a paid run costs, counted from tokens, and the limit it may not pass.

type Usage = { input: number; output: number; cacheRead?: number; cacheWrite?: number };

/** Dollars per million tokens, `cached` for input read from the cache, from the public price pages on 2026-12-28. Sol 6.2's price
 * was not found (Sol 6 is $2 and $10), so it counts at Fable's, the highest here, with no discount for cached input. */
export const prices: Record<string, { input: number; output: number; cached: number }> = {
	'claude-haiku-5-5': { input: 0.1, output: 0.5, cached: 0.1 }, 'claude-sonnet-5-5': { input: 2, output: 10, cached: 0.1 }, 'claude-sonnet-5-6': { input: 2, output: 10, cached: 0.1 },
	'claude-opus-5-5': { input: 4, output: 20, cached: 0.2 }, 'claude-opus-5-6': { input: 4, output: 20, cached: 0.2 }, 'claude-fable-5-2': { input: 8, output: 40, cached: 0.2 },
	'gpt-6.2-sol': { input: 8, output: 40, cached: 8 },
};

/** Input written to the cache costs a quarter more. A model with no price counts as the dearest. */
export function dollars(model: string, { input, output, cacheRead = 0, cacheWrite = 0 }: Usage): number {
	const price = prices[model] ?? prices['gpt-6.2-sol']!;
	return (cacheRead * price.cached + (input + cacheWrite * 1.25) * price.input + output * price.output) / 1_000_000;
}

/** What one call may cost before its usage is known: its prompt at three characters a token, and 6,000 tokens of reply. */
export const callEstimate = (model: string, prompt: string) => dollars(model, { input: prompt.length / 3, output: 6000 });

export class LimitReached extends Error {}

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
