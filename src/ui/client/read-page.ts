import { maxPageLength } from '../../config/chat-message.ts';

/** `pages`: which of a PDF's pages these words are, when it has more than one, and how many of them had none (`blank`).
 * `cut`: the tutor gets less than the whole. */
export type PageText = { text: string; cut: boolean; pages?: { from: number; to: number; total: number; blank: number } };

/** Why a file can't be read, in words for the learner. */
export class UnreadableFile extends Error {}

/** Fewer letters than this is a page number or a stray mark on a scan, not a page of words. */
const fewestLetters = 15;
const maxFileBytes = 100_000_000;

/** As much as the tutor reads at once (maxPageLength). */
export function firstPart(text: string): PageText {
	return { text: text.slice(0, maxPageLength), cut: text.length > maxPageLength };
}

/** The words of a file the learner brought, read in this browser. A PDF too long for the tutor starts at page `from`. */
export async function readFileText(file: File, from = 1): Promise<PageText> {
	if (!file.size) throw new UnreadableFile('That file is empty. Try another one.');
	if (file.size > maxFileBytes) throw new UnreadableFile('That file is too big to open here. Paste the part you’re studying.');
	if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return readPdf(file, from);
	if (file.type.startsWith('image/')) throw new UnreadableFile('Socratink can’t read photos yet. Paste the words, or add a PDF.');
	if (!file.type.startsWith('text/') && !/\.(txt|md|markdown|tex)$/i.test(file.name)) {
		throw new UnreadableFile('Socratink can’t read this kind of file yet. Save it as a PDF, or paste the words.');
	}
	const text = await file.text().catch(() => { throw new UnreadableFile('That file wouldn’t open. Paste the words instead.'); });
	if (!text.trim()) throw new UnreadableFile('There are no words in that file. Try another one.');
	return firstPart(text);
}

async function readPdf(file: File, from: number): Promise<PageText> {
	// Loaded only for a PDF. The legacy build runs on phones a few years old.
	const [{ getDocument, GlobalWorkerOptions }, { default: worker }, data] = await Promise.all([
		import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'), file.arrayBuffer(),
	]).catch(() => { throw new UnreadableFile('That file wouldn’t open. Check your connection, then try again.'); });
	GlobalWorkerOptions.workerSrc = worker;
	const loading = getDocument({ data, verbosity: 0 });
	try {
		const pdf = await loading.promise;
		const start = Math.min(Math.max(1, Math.trunc(from) || 1), pdf.numPages);
		let text = '';
		let to = start - 1;
		let cut = false;
		let blank = 0;
		for (let number = start; number <= pdf.numPages; number += 1) {
			const { items } = await (await pdf.getPage(number)).getTextContent();
			const page = items.map((item) => 'str' in item ? `${item.str}${item.hasEOL ? '\n' : ''}` : '').join('').trim();
			// Whole pages only, unless the first one alone is too long.
			if (to >= start && text.length + page.length + 2 > maxPageLength) { cut = true; break; }
			text += `${text ? '\n\n' : ''}${page}`;
			to = number;
			if ((page.match(/\p{L}/gu)?.length ?? 0) < fewestLetters) blank += 1;
		}
		if (!text.trim()) throw new UnreadableFile(start > 1 ? `There are no words from page ${start} on.`
			: 'Socratink found no words in this PDF. It may be a scan. Paste the words instead.');
		const part = firstPart(text);
		return { text: part.text, cut: cut || part.cut || start > 1, ...(pdf.numPages > 1 ? { pages: { from: start, to, total: pdf.numPages, blank } } : {}) };
	} catch (error) {
		if (error instanceof UnreadableFile) throw error;
		throw new UnreadableFile('Socratink couldn’t open this PDF. It may be locked. Paste the words instead.');
	} finally { await loading.destroy(); }
}
