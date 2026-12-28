import { isHostedEnvironment, type HostedEnvironment } from './hosted.ts';
import { appConfig } from './app.config.ts';

export const sessionCookieName = 'socratink-session';
/** Held from the start of a sign-in until its callback answers, 10 minutes at most. */
export const oauthStateCookieName = 'socratink-oauth-state';

export type SessionEnvironment = HostedEnvironment & Readonly<{
	SESSION_SECRET?: string;
}>;

export function resolveSessionSecret(environment: SessionEnvironment): string {
	const secret = environment.SESSION_SECRET?.trim();
	if (secret) return secret;

	if (isHostedEnvironment(environment)) {
		throw new Error('SESSION_SECRET is required for hosted learner sessions.');
	}

	return 'socratink-local-session-secret';
}

export function sessionUsesSecureCookie(environment: SessionEnvironment): boolean {
	return isHostedEnvironment(environment);
}

export function isSessionUserId(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && !value.includes(':');
}

export type SessionCookieKind = 'guest' | 'registered';

/** How long the browser keeps each kind of session cookie, in seconds; undefined ends it with the browser.
 * A guest has no other way back to their maps, so the cookie must outlast the longest gap before a check (30 days,
 * check-schedule.ts) with two weeks to spare; each visit starts the time again, and so does a page left open, once a week. On a shared computer the next person can
 * open that guest's work until then, unless the guest clears it in Settings (forget-guest.ts). A signed-in learner loses nothing by signing in again, and the server cannot yet
 * end their session early (#255), so theirs still ends with the browser. */
export const guestSessionMaxAge = 45 * 24 * 60 * 60;
export const registeredSessionMaxAge: number | undefined = undefined;

export type SessionCookie = Readonly<{
	userId: string;
	kind: SessionCookieKind;
	nonce: string;
}>;

const sessionCookieVersion = '1';
const sessionNonceBytes = 16;
const sessionNoncePattern = /^[0-9a-f]{32}$/;

export function generateSessionNonce(): string {
	const bytes = new Uint8Array(sessionNonceBytes);
	crypto.getRandomValues(bytes);
	return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function encodeSessionCookieValue(cookie: SessionCookie): string {
	const kind = cookie.kind === 'registered' ? 'r' : 'g';
	return `${sessionCookieVersion}.${kind}.${cookie.userId}.${cookie.nonce}`;
}

export function parseSessionCookieValue(value: unknown): SessionCookie | undefined {
	if (typeof value !== 'string' || value.length === 0) return undefined;
	const versionEnd = value.indexOf('.');
	const kindEnd = versionEnd < 0 ? -1 : value.indexOf('.', versionEnd + 1);
	const nonceStart = value.lastIndexOf('.');
	if (versionEnd <= 0 || kindEnd <= versionEnd + 1 || nonceStart <= kindEnd + 1) return undefined;
	if (value.slice(0, versionEnd) !== sessionCookieVersion) return undefined;
	const kindSegment = value.slice(versionEnd + 1, kindEnd);
	if (kindSegment !== 'g' && kindSegment !== 'r') return undefined;
	const userId = value.slice(kindEnd + 1, nonceStart);
	const nonce = value.slice(nonceStart + 1);
	if (!isSessionUserId(userId) || !sessionNoncePattern.test(nonce)) return undefined;
	return { userId, kind: kindSegment === 'r' ? 'registered' : 'guest', nonce };
}

export function namespacedConversationId(userId: string, nonce: string): string {
	return `${userId}:${nonce}`;
}

export function conversationBelongsToUser(
	conversationId: string,
	userId: string,
	aliases: readonly string[] = [],
): boolean {
	if (!isSessionUserId(userId)) return false;
	const ids = [userId, ...aliases.filter((alias) => isSessionUserId(alias))];
	return ids.some((id) => {
		const prefix = `${id}:`;
		return conversationId.startsWith(prefix) && conversationId.length > prefix.length;
	});
}

export function userIdFromConversationId(conversationId: string | undefined): string | undefined {
	if (!conversationId) return undefined;
	const separator = conversationId.indexOf(':');
	if (separator <= 0) return undefined;
	const userId = conversationId.slice(0, separator);
	return conversationBelongsToUser(conversationId, userId) ? userId : undefined;
}

export function chatConversationIdFromPath(path: string): string | undefined {
	const prefix = `${appConfig.chatAgentPath}/`;
	if (!path.startsWith(prefix)) return undefined;
	const id = path.slice(prefix.length).split('/')[0];
	if (!id) return undefined;
	try {
		return decodeURIComponent(id);
	} catch {
		return id;
	}
}
