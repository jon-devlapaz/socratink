import { appConfig } from '../config/app.config.ts';
import { isSessionUserId } from '../config/session.ts';

export type SessionUser = {
	userId: string;
	aliases: string[];
	kind: 'guest' | 'registered';
	/** Present when the curated map library is on, so Home asks for it. */
	library?: true;
	/** The model ids of tutor "a" and "b" when the server offers both. */
	tutorModels?: [string, string];
	/** Minted just now, after the server said this browser held no session: a new guest, who owns no maps yet. */
	fresh?: true;
};

/** When the server last started this page's guest's time again; 0 when it has not, as while a sign-in is under way. */
let renewedAt = 0;
const renewEvery = 7 * 24 * 60 * 60 * 1000;
/** An account has nothing to renew, so it counts as done. */
const noteRenewal = (answer: { kind?: unknown; renewed?: unknown } | null) => { renewedAt = answer?.renewed === true || answer?.kind === 'registered' ? Date.now() : 0; };

/** The session this browser holds; null when the server says it holds none, undefined when the read failed. `visit` is for
 * opening a page: it starts a guest's time again. An open page asks without it, so a late answer changes nothing. One left
 * open counts as a visit once a week, or its guest would run out (guestSessionMaxAge). */
export async function readSession({ visit = false } = {}): Promise<SessionUser | null | undefined> {
	const renew = visit || Date.now() - renewedAt > renewEvery;
	try {
		const response = await fetch(`${appConfig.sessionPath}${renew ? '?visit=1' : ''}`, { credentials: 'same-origin' });
		if (response.status === 401) return null;
		if (!response.ok) return undefined;
		const answer = await response.json();
		if (renew) noteRenewal(answer);
		return sessionUserFromUnknown(answer);
	} catch {
		return undefined;
	}
}

export async function readOrCreateSession(): Promise<SessionUser | undefined> {
	try {
		const held = await readSession({ visit: true });
		const session = held ?? { ...(await createSession()), ...(held === null ? { fresh: true as const } : {}) };
		// Home does not wait for the claim: pilot learners arrive on invite links (slow-4G audit, 2026-12-14).
		if (typeof window !== 'undefined') void claimInvite().catch(() => {});
		return session;
	} catch {
		return undefined;
	}
}

/** A study invite link (`/?invite=<code>`) ties this learner to the code, then the code leaves the address
 * bar so a shared or bookmarked page does not carry it. A failed claim keeps the code for the next load. */
export async function claimInvite(location: Pick<Location, 'href'> = window.location, history: Pick<History, 'replaceState' | 'state'> = window.history,
	send: typeof fetch = fetch): Promise<void> {
	const url = new URL(location.href);
	const code = url.searchParams.get('invite');
	if (!code) return;
	const response = await send(`${appConfig.sessionPath}/invite`, { method: 'POST', credentials: 'same-origin',
		headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) }).catch(() => undefined);
	if (!response?.ok && response?.status !== 400) return;
	url.searchParams.delete('invite');
	history.replaceState(history.state, '', url.pathname + url.search + url.hash);
}

async function createSession(): Promise<SessionUser> {
	const response = await fetch(appConfig.sessionPath, {
		method: 'POST',
		credentials: 'same-origin',
	});
	if (!response.ok) throw new Error('Unable to start a session.');
	const answer = await response.json();
	const session = sessionUserFromUnknown(answer);
	if (!session) throw new Error('Unable to start a session.');
	noteRenewal(answer);
	return session;
}

/** Ends this guest's session in this browser and starts a new guest's, whose id it returns. The server keeps the work, and
 * the guest turns used stay used. Undefined when the browser no longer holds this guest, as after a sign-in in another tab:
 * then nothing ends. Throws when the session could not end. */
export async function replaceGuestSession(userId: string): Promise<string | undefined> {
	const held = await readSession();
	if (held === undefined) throw new Error('The session could not be read.');
	if (held && (held.kind !== 'guest' || held.userId !== userId)) return undefined;
	const ended = await fetch(`${appConfig.sessionPath}/logout`, { cache: 'no-store', credentials: 'same-origin', redirect: 'manual' });
	// The route answers with a redirect to the sign-in page, which a script need not follow.
	if (ended.type !== 'opaqueredirect') throw new Error('The session did not end.');
	const next = await createSession();
	// Another tab's read, answered in between, can put the old cookie back.
	if (next.userId === userId) throw new Error('The session did not end.');
	return next.userId;
}

export type AuthProviders = {
	google: boolean;
	github: boolean;
};

export function loginErrorCopy(code: string | null): string | undefined {
	switch (code) {
		case 'auth_failed':
			return "Sign-in didn't complete. Please try again.";
		case 'unverified_email':
			return "That account's email isn't verified. Verify it with the provider, then try again.";
		default:
			return undefined;
	}
}

const noAuthProviders: AuthProviders = { google: false, github: false };

export async function loadAuthProviders(): Promise<AuthProviders> {
	try {
		const response = await fetch(appConfig.authProvidersPath, { credentials: 'same-origin' });
		if (!response.ok) return noAuthProviders;
		return authProvidersFromUnknown(await response.json());
	} catch {
		return noAuthProviders;
	}
}

function authProvidersFromUnknown(value: unknown): AuthProviders {
	if (typeof value !== 'object' || value === null) return noAuthProviders;
	const record = value as { google?: unknown; github?: unknown };
	return {
		google: record.google === true,
		github: record.github === true,
	};
}

function sessionUserFromUnknown(value: unknown): SessionUser | undefined {
	if (typeof value !== 'object' || value === null || !('userId' in value) || !('aliases' in value)) {
		return undefined;
	}
	const record = value as { userId: unknown; aliases: unknown; kind?: unknown; library?: unknown; tutorModels?: unknown };
	if (!isSessionUserId(record.userId) || !Array.isArray(record.aliases)) return undefined;
	if (record.kind !== 'guest' && record.kind !== 'registered') return undefined;
	return {
		userId: record.userId,
		aliases: record.aliases.filter(isSessionUserId),
		kind: record.kind,
		...(record.library === true && { library: true as const }),
		...(Array.isArray(record.tutorModels) && record.tutorModels.length === 2 && record.tutorModels.every((id) => typeof id === 'string')
			&& { tutorModels: record.tutorModels as [string, string] }),
	};
}
