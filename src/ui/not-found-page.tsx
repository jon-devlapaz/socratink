import { Button } from '@/components/ui/button';
import wordmark from './brand-wordmark.png';

export function NotFoundPage() {
	return (
		<main className="app-canvas not-found" aria-labelledby="not-found-title">
			<img className="not-found-wordmark" src={wordmark} alt="Socratink" />
			<h1 id="not-found-title">Page not found</h1>
			<p className="not-found-line">The link may be old or mistyped. Your&nbsp;work is safe.</p>
			<nav aria-label="Find your way back">
				<Button asChild className="discovery-primary">
					<a href="/">Home</a>
				</Button>
				<Button asChild variant="link">
					<a href="/login">Sign in</a>
				</Button>
			</nav>
		</main>
	);
}
