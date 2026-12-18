/** The tutor's ink on the learner's answer: when a reply quotes the learner's own words back, those words are
 * underlined in the answer, so the learner sees what the tutor read. Only words the learner wrote are marked,
 * and a mark is never a grade: the reply says what is right or wrong (PEDAGOGY.md rule 8). */

export type InkRange = { start: number; end: number };
export type InkSegment = { text: string; marked: boolean };

/** A quote shorter than this marks a stray word, not a thought. */
const MIN_QUOTE_LETTERS = 12;
const QUOTE = /"([^"\n]+)"|“([^”\n]+)”/g;

/** Where each phrase the tutor quotes stands in the learner's text, in reading order, with no overlaps. */
export function inkMarks(learnerText: string, tutorText: string): InkRange[] {
	const { flat, map } = flatten(learnerText);
	const found: InkRange[] = [];
	for (const match of tutorText.matchAll(QUOTE)) {
		const quote = flatten(match[1] ?? match[2] ?? '').flat.replace(/^[\s.,;:!?]+|[\s.,;:!?]+$/g, '');
		if (quote.replace(/[^\p{L}\p{N}]/gu, '').length < MIN_QUOTE_LETTERS) continue;
		const at = flat.indexOf(quote);
		const start = map[at];
		const last = map[at + quote.length - 1];
		if (at < 0 || start === undefined || last === undefined) continue;
		found.push({ start, end: last + 1 });
	}
	found.sort((a, b) => a.start - b.start || b.end - a.end);
	const marks: InkRange[] = [];
	for (const range of found) {
		const last = marks.at(-1);
		if (last && range.start < last.end) continue;
		marks.push(range);
	}
	return marks;
}

/** The learner's text as plain and marked parts that join back to it exactly. */
export function inkSegments(text: string, marks: readonly InkRange[]): InkSegment[] {
	const parts: InkSegment[] = [];
	let at = 0;
	for (const { start, end } of marks) {
		if (start > at) parts.push({ text: text.slice(at, start), marked: false });
		parts.push({ text: text.slice(start, end), marked: true });
		at = end;
	}
	if (at < text.length) parts.push({ text: text.slice(at), marked: false });
	return parts;
}

/** Lower case with each run of space as one space; `map` gives each flat index its place in the original. */
function flatten(text: string): { flat: string; map: number[] } {
	let flat = '';
	const map: number[] = [];
	for (let i = 0; i < text.length; i++) {
		const char = text.charAt(i);
		if (/\s/.test(char)) {
			if (flat.endsWith(' ')) continue;
			flat += ' ';
			map.push(i);
			continue;
		}
		const lower = char.toLowerCase(); // can be longer than the letter, so map each unit back to it
		flat += lower;
		for (let unit = 0; unit < lower.length; unit++) map.push(i);
	}
	return { flat, map };
}
