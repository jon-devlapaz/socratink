import { randomId } from './random-id.ts';

const flagPrefix = (userId: string) => `socratink-unsent-work:${userId}:`;
/** A flag older than this may be a crashed or a frozen tab. */
const flagFreshMs = 120_000;

/** Whether another open tab holds unsent work now, read before this page has a flag of its own. */
export function workInAnotherTab(userId: string): boolean {
	try {
		return Object.keys(localStorage).filter((key) => key.startsWith(flagPrefix(userId))).some((key) => {
			const flag = JSON.parse(localStorage.getItem(key) ?? 'null') as { hasWork?: unknown; updatedAt?: unknown } | null;
			return flag?.hasWork === true && typeof flag.updatedAt === 'number' && Date.now() - flag.updatedAt <= flagFreshMs;
		});
	} catch {
		return true;
	}
}

export function mountUnsentWork(userId: string, hasWork: () => boolean) {
	const prefix = flagPrefix(userId);
	const key = prefix + randomId();
	let available = true;
	let disposed = false;
	let unloading = false;
	function sync() {
		if (disposed || unloading) return;
		try {
			localStorage.setItem(key, JSON.stringify({ hasWork: hasWork(), updatedAt: Date.now() }));
			available = true;
		} catch {
			available = false;
		}
	}
	function changed() {
		queueMicrotask(sync);
	}
	function remove() {
		try {
			localStorage.removeItem(key);
		} catch {
			available = false;
		}
	}
	// Closing a tab blurs its edited composer, and the "change" that fires can come after pagehide,
	// so nothing writes the flag again once the page is going away.
	function hide(event: PageTransitionEvent) {
		if (event.persisted) return sync();
		unloading = true;
		remove();
	}
	function show() {
		unloading = false;
		sync();
	}
	// A flag past expiry may be a crashed tab or a frozen one that still holds a draft,
	// so it reads as unknown, never as empty. Only a confirmed Start over removes it.
	function otherWork(removeExpired: boolean): 'present' | 'empty' | 'unknown' {
		let result: 'present' | 'empty' | 'unknown' = 'empty';
		for (const other of Object.keys(localStorage)) {
			if (other === key || !other.startsWith(prefix)) continue;
			let flag;
			try {
				flag = JSON.parse(localStorage.getItem(other) ?? 'null');
			} catch {
				flag = null;
			}
			if (typeof flag?.hasWork !== 'boolean' || typeof flag?.updatedAt !== 'number' || !Number.isFinite(flag.updatedAt)) {
				localStorage.removeItem(other);
				continue;
			}
			if (Date.now() - flag.updatedAt > flagFreshMs) {
				if (removeExpired || !flag.hasWork) localStorage.removeItem(other);
				else if (result === 'empty') result = 'unknown';
				continue;
			}
			if (flag.hasWork) result = 'present';
		}
		return result;
	}
	document.addEventListener('input', changed);
	document.addEventListener('change', changed);
	document.addEventListener('click', changed);
	window.addEventListener('pageshow', show);
	window.addEventListener('pagehide', hide);
	const heartbeat = window.setInterval(sync, 15_000);
	sync();
	return {
		sync,
		elsewhere(): 'present' | 'empty' | 'unknown' {
			sync();
			if (!available) return 'unknown';
			try {
				return otherWork(false);
			} catch {
				return 'unknown';
			}
		},
		clearStale() {
			try {
				otherWork(true);
			} catch {
				available = false;
			}
		},
		dispose() {
			disposed = true;
			window.clearInterval(heartbeat);
			document.removeEventListener('input', changed);
			document.removeEventListener('change', changed);
			document.removeEventListener('click', changed);
			window.removeEventListener('pageshow', show);
			window.removeEventListener('pagehide', hide);
			remove();
		},
	};
}
