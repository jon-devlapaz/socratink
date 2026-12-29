/** Whether code itself saw help before an answer, apart from the grader's `aided` and the tutor's own
 * reveal marks, both model judgments. The north star needs "unaided" that no model decides, so this
 * is stored beside them and compared before anything relies on it. */

const withoutFences = (text: string) => text.replace(/^ {0,3}(```|~~~)[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, '');

/** Words of statement in a reply: fenced blocks (such as the skill map), inline code, quotes and questions left out. */
export function statementWords(text: string): number {
	const prose = withoutFences(text)
		.replace(/`[^`\n]*`/g, '')
		.split('\n').filter((line) => !/^\s*>/.test(line)).join('\n');
	return prose.replace(/[^.!?\n]*\?+/g, ' ').split(/\s+/).filter(Boolean).length;
}

// Hand read of 140 replies from paid eval runs (2026-12-02): at 60 statement words a reply was teaching
// 6 times in 7, and the tutor had marked only 13 of 52 teaching replies.
const teachingWords = 60;

/** The question the learner answered carried help: it was marked as a reveal, or it explained at length.
 * When the answer before it was graded right, the reply's opening paragraph is feedback on that answer:
 * confirming what the learner got right is not help, so its words are not counted. A correction is help
 * (PEDAGOGY.md rules 5 and 6), so after any other grade every word counts. A reply of one paragraph counts in full. */
export function sawHelp(question: { text: string; revealed: boolean; afterRight?: boolean }): boolean {
	return question.revealed || teachingWordsIn(question) >= teachingWords;
}

/** The statement words `sawHelp` counted in a question, so a trace can say why an answer was stored as seen-help. */
export function teachingWordsIn(question: { text: string; afterRight?: boolean }): number {
	return statementWords(question.afterRight ? withoutFeedback(question.text) : question.text);
}

function withoutFeedback(text: string): string {
	const [first = '', ...rest] = text.trim().split(/\n[ \t]*\n/);
	return rest.length > 0 && !/^ {0,3}(```|~~~)/.test(first) ? rest.join('\n\n') : text;
}
