import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { loadAuthProviders, loginErrorCopy, type AuthProviders } from './session.ts';
import wordmark from './brand-wordmark.png';
import { dataUseNote } from '../config/data-use.ts';

type Provider = 'google' | 'github';
const lastUsedKey = 'socratink-last-sign-in';

function readLastUsed(): Provider | undefined {
	try {
		const value = localStorage.getItem(lastUsedKey);
		return value === 'google' || value === 'github' ? value : undefined;
	} catch {
		return undefined;
	}
}

export function LoginPage() {
	const [providers, setProviders] = useState<AuthProviders>();
	const [providerPointer, setProviderPointer] = useState(false);
	const [error, setError] = useState<string>();
	/** The provider this browser signed in with last time. Read after hydration, so the prerendered page matches. */
	const [lastUsed, setLastUsed] = useState<Provider>();
	/** The provider whose sign-in is starting: its key stays pressed, and a second press does nothing. */
	const [starting, setStarting] = useState<Provider>();
	useEffect(() => {
		setLastUsed(readLastUsed());
		// Back from the provider's page can restore this page from the cache with a key still pressed.
		const restored = (event: PageTransitionEvent) => { if (event.persisted) setStarting(undefined); };
		addEventListener('pageshow', restored);
		void loadAuthProviders().then(setProviders);
		const url = new URL(location.href);
		if (!url.searchParams.has('error')) return;
		setError(loginErrorCopy(url.searchParams.get('error')));
		url.searchParams.delete('error');
		history.replaceState(history.state, '', url);
		return () => removeEventListener('pageshow', restored);
	}, []);
	const start = (provider: Provider) => {
		if (starting) return;
		setStarting(provider);
		try {
			localStorage.setItem(lastUsedKey, provider);
		} catch {
			// Private modes can refuse storage; sign-in still works without the Last used label.
		}
		location.assign(`/api/auth/${provider}/login`);
	};
	const providerKey = (provider: Provider) => ({
		'aria-busy': starting === provider || undefined,
		'aria-disabled': (starting !== undefined && starting !== provider) || undefined,
		'aria-describedby': lastUsed === provider ? 'login-last-used' : undefined,
	});
	const lastUsedTag = (provider: Provider) => lastUsed === provider && (
		<span className="login-last-used" aria-hidden="true">Last used</span>
	);
	return (
		<>
			<Button asChild variant="link">
				<a className="skip-link" href="#main-content">
					Skip to main content
				</a>
			</Button>

			<main id="main-content" className="login-shell" tabIndex={-1}>
				<Card className="login-card" aria-labelledby="login-title">
					<header className="login-brand">
						<Button asChild variant="link">
							<a className="login-wordmark" href="/" aria-label="Socratink home">
								<span className="login-mark" aria-hidden="true"></span>
								<img className="login-wordmark-img" src={wordmark} alt="" />
							</a>
						</Button>
						<h1 id="login-title">Sign in</h1>
						<p className="login-reason">Sign in to keep your conversations across devices.</p>
					</header>

					<div className="login-body">
						{error && (
							<p className="login-error" id="login-error" role="alert">
								{error}
							</p>
						)}
						<div
							className="login-oauth"
							data-pointer={providerPointer || undefined}
							onPointerDown={() => setProviderPointer(true)}
							onKeyDown={() => setProviderPointer(false)}
							onKeyUp={() => setProviderPointer(false)}
						>
							{providers?.google && (
								<div className="login-oauth-slot">
									<Button
										type="button"
										variant="outline"
										id="login-google"
										className="login-oauth-btn"
										onClick={() => start('google')}
										data-provider="google"
										{...providerKey('google')}
									>
										{/* Google's own mark in full colour, as its sign-in branding rules ask. */}
										<svg viewBox="0 0 48 48" aria-hidden="true">
											<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
											<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
											<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
											<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
										</svg>
										<span>Continue with Google</span>
									</Button>
									{lastUsedTag('google')}
								</div>
							)}
							{providers?.github && (
								<div className="login-oauth-slot">
									<Button
										type="button"
										variant="outline"
										className="login-oauth-btn"
										onClick={() => start('github')}
										data-provider="github"
										{...providerKey('github')}
									>
										<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
											<path
												fillRule="evenodd"
												clipRule="evenodd"
												d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
											/>
										</svg>
										<span>Continue with GitHub</span>
									</Button>
									{lastUsedTag('github')}
								</div>
							)}
							{lastUsed && <span hidden id="login-last-used">You used this last time.</span>}
						</div>
						<Button asChild variant="link" className="login-guest">
							<a href="/">Keep going as a guest</a>
						</Button>
					</div>
				</Card>
				<footer className="login-notes">
					{(providers?.google || providers?.github) && (
						<p className="login-privacy" id="login-privacy">
							Socratink keeps only your email address from {providers.google && providers.github ? 'Google or GitHub' : providers.google ? 'Google' : 'GitHub'}, and can't post anything for you.
						</p>
					)}
					<p className="login-privacy" id="data-use">{dataUseNote}</p>
				</footer>
			</main>
		</>
	);
}
