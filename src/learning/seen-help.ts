/** Whether code itself saw help before an answer, apart from the grader's `aided` and the tutor's own
 * reveal marks, both model judgments. The north star needs "unaided" that no model decides, so this
 * is stored beside them and compared before anything relies on it. */

/** Words of statement in a reply: fenced blocks (such as the skill map), inline code, quotes and questions left out. */
export function statementWords(text: string): number {
	const prose = text.replace(/^ {0,3}(```|~~~)[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, '')
		.replace(/`[^`\n]*`/g, '')
		.split('\n').filter((line) => !/^\s*>/.test(line)).join('\n');
	return prose.replace(/[^.!?\n]*\?+/g, ' ').split(/\s+/).filter(Boolean).length;
}

// Hand read of 140 replies from paid eval runs (2026-12-02): at 60 statement words a reply was teaching
// 6 times in 7, and the tutor had marked only 13 of 52 teaching replies.
const teachingWords = 60;

/** The question the learner answered carried help: it was marked as a reveal, or it explained at length. */
export function sawHelp(question: { text: string; revealed: boolean }): boolean {
	return question.revealed || statementWords(question.text) >= teachingWords;
}
