import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { loadAuthProviders, loginErrorCopy, type AuthProviders } from './session.ts';
import wordmark from './brand-wordmark.png';
import { dataUseNote } from '../config/data-use.ts';

export function LoginPage() {
	const [providers, setProviders] = useState<AuthProviders>();
	const [providerPointer, setProviderPointer] = useState(false);
	const [error, setError] = useState<string>();
	useEffect(() => {
		void loadAuthProviders().then(setProviders);
		const url = new URL(location.href);
		if (!url.searchParams.has('error')) return;
		setError(loginErrorCopy(url.searchParams.get('error')));
		url.searchParams.delete('error');
		history.replaceState(history.state, '', url);
	}, []);
	return (
		<>
			<Button asChild variant="link">
				<a className="skip-link" href="#main-content">
					Skip to main content
				</a>
			</Button>

			<main id="main-content" className="login-shell" tabIndex={-1}>
				<Card
					className="login-card gap-0 rounded-none border-x-0 bg-transparent shadow-none"
					aria-labelledby="login-title"
				>
					<header className="login-brand">
						<Button asChild variant="link">
							<a className="login-wordmark" href="/" aria-label="Socratink home">
								<span className="login-mark" aria-hidden="true"></span>
								<img className="login-wordmark-img" src={wordmark} alt="" />
							</a>
						</Button>
						<h1 id="login-title">Sign in</h1>
					</header>

					<div className="login-body">
						<p className="login-reason">Sign in to keep your conversations across devices.</p>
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
								<Button
									type="button"
									variant="outline"
									className="login-oauth-btn"
									onClick={() => location.assign('/api/auth/google/login')}
									data-provider="google"
								>
									<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
										<path d="M12.479 14.265v-3.279h11.049c.108.571.164 1.247.164 1.979 0 2.46-.672 5.502-2.84 7.669C18.744 22.829 16.051 24 12.483 24 5.869 24 .308 18.613.308 12S5.869 0 12.483 0c3.659 0 6.265 1.436 8.223 3.307L18.392 5.62c-1.404-1.317-3.307-2.341-5.913-2.341C7.65 3.279 3.873 7.171 3.873 12s3.777 8.721 8.606 8.721c3.132 0 4.916-1.258 6.059-2.401.927-.927 1.537-2.251 1.777-4.059l-7.854.004z" />
									</svg>
									<span>Continue with Google</span>
								</Button>
							)}
							{providers?.github && (
								<Button
									type="button"
									variant="outline"
									className="login-oauth-btn"
									onClick={() => location.assign('/api/auth/github/login')}
									data-provider="github"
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
							)}
						</div>
						{(providers?.google || providers?.github) && (
							<p className="login-privacy" id="login-privacy">
								Socratink keeps only your email address from {providers.google && providers.github ? 'Google or GitHub' : providers.google ? 'Google' : 'GitHub'}, and can't post anything for you.
							</p>
						)}
						<p className="login-privacy" id="data-use">{dataUseNote}</p>
						<Button asChild variant="link" className="login-guest">
							<a href="/">Keep going as a guest</a>
						</Button>
					</div>
				</Card>
			</main>
		</>
	);
}
