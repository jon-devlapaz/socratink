// Redirect the real provider's HTTP transport; routing and Pi run unchanged.
const providerOrigin = new URL(process.env.REQUEST_PATH_SMOKE_PROVIDER_ORIGIN);
if (providerOrigin.hostname !== '127.0.0.1' || providerOrigin.protocol !== 'http:') {
	throw new Error('Request-path smoke requires a loopback fake provider.');
}
const originalFetch = globalThis.fetch;
// Hand the caller's own arguments to fetch: a `new Request` copy loses their abort signal after a garbage collection.
globalThis.fetch = (input, init) => {
	const url = new URL(input instanceof Request ? input.url : input);
	if (url.origin === providerOrigin.origin) return originalFetch(input, init);
	throw new Error(`Request-path smoke blocked outbound request to ${url.origin}`);
};
