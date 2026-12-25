// Keep the built app's OAuth and provider routing intact.
// Only external HTTP transports are replaced with a loopback fixture.
const fixture = new URL(process.env.POSTGRES_SMOKE_FIXTURE_ORIGIN);
if (fixture.protocol !== 'http:' || fixture.hostname !== '127.0.0.1') {
	throw new Error('Postgres smoke requires a loopback fixture.');
}
const redirects = new Map([
	['https://ingest.modem.dev/feedback', '/feedback'],
	['https://oauth2.googleapis.com/token', '/oauth/token'],
	['https://openidconnect.googleapis.com/v1/userinfo', '/oauth/userinfo'],
]);
const originalFetch = globalThis.fetch;
// Hand the caller's own arguments to fetch: a `new Request` copy loses their abort signal after a garbage collection.
globalThis.fetch = (input, init) => {
	const url = new URL(input instanceof Request ? input.url : input);
	const path = redirects.get(`${url.origin}${url.pathname}`);
	if (path && input instanceof Request) throw new Error('Postgres smoke redirects only fetch(url, init) calls.');
	if (path) return originalFetch(`${fixture.origin}${path}`, init);
	if (url.origin === fixture.origin) return originalFetch(input, init);
	throw new Error(`Postgres smoke blocked outbound request to ${url.origin}`);
};
