/** Sharing a cleared room (Nestojko et al. 2014: expecting to teach helps you learn). The post is the
 * learner's own words, which they edit before anything leaves the page. Plain share links only: no
 * sign-in to X or LinkedIn, no tracking, and nothing is sent until the learner posts it there. */

export function shareDraft(roomTitle: string, words: string): string {
	return `${roomTitle}, in my own words:\n\n${words}`;
}

/** LinkedIn documents no text prefill, so the page also copies the text for the learner to paste. */
export function shareLinks(text: string): { x: string; linkedIn: string } {
	const encoded = encodeURIComponent(text);
	return {
		x: `https://x.com/intent/post?text=${encoded}`,
		linkedIn: `https://www.linkedin.com/feed/?shareActive=true&text=${encoded}`,
	};
}
