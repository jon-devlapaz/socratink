import { appConfig } from '../config/app.config.ts';
import { isSessionUserId } from '../config/session.ts';

export type SessionUser = {
	userId: string;
	aliases: string[];
	kind: 'guest' | 'registered';
	/** Present when two tutors are set up side by side, so Settings offers the pick. */
	tutorChoice?: true;
	/** Present when the curated map library is on, so Home asks for it. */
	library?: true;
};

async function readSession(): Promise<SessionUser | undefined> {
	try {
		const response = await fetch(appConfig.sessionPath, { credentials: 'same-origin' });
		if (!response.ok) return undefined;
		return sessionUserFromUnknown(await response.json());
	} catch {
		return undefined;
	}
}

export async function readOrCreateSession(): Promise<SessionUser | undefined> {
	try {
		return (await readSession()) ?? (await createSession());
	} catch {
		return undefined;
	}
}

async function createSession(): Promise<SessionUser> {
	const response = await fetch(appConfig.sessionPath, {
		method: 'POST',
		credentials: 'same-origin',
	});
	if (!response.ok) throw new Error('Unable to start a session.');
	const session = sessionUserFromUnknown(await response.json());
	if (!session) throw new Error('Unable to start a session.');
	return session;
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
	const record = value as { userId: unknown; aliases: unknown; kind?: unknown; tutorChoice?: unknown; library?: unknown };
	if (!isSessionUserId(record.userId) || !Array.isArray(record.aliases)) return undefined;
	if (record.kind !== 'guest' && record.kind !== 'registered') return undefined;
	return {
		userId: record.userId,
		aliases: record.aliases.filter(isSessionUserId),
		kind: record.kind,
		...(record.tutorChoice === true && { tutorChoice: true as const }),
		...(record.library === true && { library: true as const }),
	};
}
