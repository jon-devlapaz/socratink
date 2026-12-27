// Offline map quality checker (spike, 2026-12-18). Reads a curated map and flags written questions a learner could
// be marked wrong on through no fault of their own. Free rules run in code; model checks are written out as a task
// pack for a model to answer and read back with --answers. Nothing here calls a model or touches the app.
// Idea source: AustinAWay/Speedrun (MIT), which solves each question blind before it ships. See
// experiments/2026-12-18-map-quality-spike.md for what this catches and misses.
import { readFileSync, writeFileSync } from 'node:fs';

const STOP = new Set(('a an and are as at be been but by can could did do does for from had has have how i if in into is it '
	+ 'its me more most my no not of on one or our so such than that the their them then there these they this those to '
	+ 'two up us was we were what when where which who why will with would you your about after before each just only '
	+ 'other same some very say give name explain describe tell show').split(' '));

const stem = (word) => word.replace(/(?:ing|ed|es|s)$/u, '') || word;
/** Content words of a text, lower case and roughly stemmed, as a set. */
export function words(text) {
	return new Set((text.toLowerCase().replaceAll('’', "'").match(/[\p{L}\p{N}%]+/gu) ?? [])
		.filter((word) => !STOP.has(word) && word.length > 1).map(stem));
}
const share = (part, whole) => (part.size ? [...part].filter((word) => whole.has(word)).length / part.size : 0);
const jaccard = (a, b) => {
	const union = new Set([...a, ...b]).size;
	return union ? [...a].filter((word) => b.has(word)).length / union : 0;
};

const OPEN_SET = /\b(?:two|three) (?:\w+ )?(?:ways|reasons|places|things|kinds|flaws|safeguards|problems|risks|signs|costs|benefits|limits)\b/iu;
const COUNT = { two: 2, three: 3, both: 2 };
/** How many separate things a prompt asks for: extra question marks, ", and what/why/..." clauses, "two reasons". */
export function askCount(prompt) {
	const text = prompt.toLowerCase();
	const marks = Math.max(1, (text.match(/\?/gu) ?? []).length);
	const wh = 'what|which|how|why|where|when|who';
	const verb = 'would|will|is|are|does|do|did|can|could|should|say|give|name';
	const joined = (text.match(new RegExp(`,\\s*(?:(?:and|or)\\s+)?(?:${wh})\\b|,\\s*(?:and|or)\\s+(?:${verb})\\b`, 'gu')) ?? []).length
		+ (text.match(/(?<!,\s*)\band (?:why|how)\b/gu) ?? []).length;
	const counted = Math.max(0, ...[...text.matchAll(/\b(two|three|both)\b/gu)].map((match) => COUNT[match[1]]));
	// "Name the hit rate and the false-alarm rate": an imperative naming two things asks for two.
	const listed = /^(?:.*[.?]\s+)?(?:name|give|list|state)\b[^.?]*\band\b/u.test(text) ? 2 : 1;
	return Math.max(marks + joined, counted, listed);
}

/** Free rule flags for every written question of a curated map. */
export function checkMap(curated) {
	const rooms = curated.rooms;
	const all = rooms.flatMap((room) => room.checks.map((check, index) => ({ room: room.room, q: index + 1, ...check })));
	return all.map((item, at) => {
		const flags = [];
		const room = rooms.find((entry) => entry.room === item.room);
		const prompt = words(item.prompt);
		const asks = askCount(item.prompt);
		if (item.keyIdeas.length > asks) {
			flags.push({ rule: 'asks-fewer', detail: `asks for ${asks}, key holds ${item.keyIdeas.length}` });
		}
		// "Name two ways..." has many fair pairs; a key that fixes one pair marks a fair answer partly right (PR 551 residual 2).
		// A flag for review, never a pass: no wording proves the set closed. Reviewed prompt and key pairs live in the tests.
		if (OPEN_SET.test(item.prompt)) {
			flags.push({ rule: 'open-set-key', detail: 'asks for a number of things from an open set; check the key accepts other fair ones' });
		}
		for (const idea of item.keyIdeas) {
			const ideaWords = words(idea);
			if (ideaWords.size >= 2 && share(ideaWords, prompt) >= 0.8) flags.push({ rule: 'prompt-states-key', detail: idea });
			// The lesson shows before checks 2 to 4 in the same sitting (curated-maps.test.mjs), so it must not hold their answers.
			if (room.lesson && item.q > 1 && ideaWords.size >= 2) {
				const sentence = room.lesson.split(/(?<=[.!?])\s+/u).find((line) => share(ideaWords, words(line)) >= 0.8);
				if (sentence) flags.push({ rule: 'lesson-states-key', detail: `${idea} <- ${sentence}` });
			}
			// A room asks its questions in order in one sitting, so an earlier prompt must not hold a later answer (PR 540).
			const told = ideaWords.size >= 4 && room.checks.slice(0, item.q - 1).findIndex((earlier) => share(ideaWords, words(earlier.prompt)) >= 0.5);
			if (typeof told === 'number' && told >= 0) flags.push({ rule: 'earlier-prompt-states-key', detail: `${idea} <- Q${told + 1}` });
		}
		for (const other of all.slice(at + 1)) {
			const overlap = jaccard(prompt, words(other.prompt));
			if (overlap >= 0.5) flags.push({ rule: 'near-duplicate', detail: `${other.room}/Q${other.q} (${overlap.toFixed(2)})` });
		}
		const ask = words(`${item.prompt} ${item.keyIdeas.join(' ')}`);
		const own = room.lesson ? share(ask, words(room.lesson)) : 0;
		const best = rooms.filter((entry) => entry !== room && entry.lesson)
			.map((entry) => ({ room: entry.room, fit: share(ask, words(entry.lesson)) })).sort((a, b) => b.fit - a.fit)[0];
		if (room.lesson && best && best.fit >= 0.35 && best.fit > own + 0.15) {
			flags.push({ rule: 'other-room', detail: `fits ${best.room} lesson ${best.fit.toFixed(2)} vs own ${own.toFixed(2)}` });
		}
		return { id: `${item.room}/Q${item.q}`, prompt: item.prompt, keyIdeas: item.keyIdeas, flags };
	});
}

/** Model tasks, one per role, each holding only what that role may see (Speedrun: the solver never sees the key). */
export function taskPack(curated) {
	const asked = [];
	const solve = [];
	const accuracy = [];
	for (const room of curated.rooms) {
		room.checks.forEach((check, index) => {
			const id = `${room.room}/Q${index + 1}`;
			check.keyIdeas.forEach((idea, k) => asked.push({ id: `${id}/K${k + 1}`, prompt: check.prompt, keyIdea: idea }));
			if (room.lesson) solve.push({ id, lesson: room.lesson, prompt: check.prompt });
			accuracy.push({ id, topic: curated.topic, prompt: check.prompt, keyIdeas: check.keyIdeas });
		});
	}
	return {
		asked: { instructions: ASKED, tasks: asked },
		solve: { instructions: SOLVE, tasks: solve },
		accuracy: { instructions: ACCURACY, tasks: accuracy },
	};
}

const ASKED = 'You see one written question and one idea from its answer key, never the lesson. A learner who answers '
	+ 'exactly what the question asks, fully and correctly, and adds nothing extra: must their answer contain this idea? '
	+ 'Answer "yes" only if leaving the idea out would make the answer incomplete or wrong for this question as worded. '
	+ 'Answer "no" if the idea is a further point the question does not ask for, however true. Return {id, asked: "yes"|"no", reason} '
	+ 'with a reason of one sentence.';
const SOLVE = 'You are a learner who has read only this lesson. Answer the question in two to four sentences from the lesson '
	+ 'and plain reasoning. If the lesson does not teach something the question needs, say what is missing in "missing" and '
	+ 'still give your best answer. Return {id, answer, missing}.';
const ACCURACY = 'Check each key idea of a written question for a learner. Flag only real faults: an idea that is false or '
	+ 'disputed, an idea that does not answer this question, or a question with more than one fair answer that the key would '
	+ 'mark partly right. Return {id, checked: one sentence on what you checked for this task, faults: [{kind: "false"|"off-question"|"other-fair-answer", detail}]}, empty faults when clean.';

/** Judge tasks for the solve role: each lesson-only answer against its key, so the judge sees the key but never wrote the answer. */
export function judgeTasks(curated, solved) {
	const keys = new Map(curated.rooms.flatMap((room) => room.checks.map((check, index) => [`${room.room}/Q${index + 1}`, check])));
	return { instructions: JUDGE, tasks: solved.map((row) => ({ id: row.id, prompt: keys.get(row.id).prompt, learnerAnswer: row.answer, keyIdeas: keys.get(row.id).keyIdeas })) };
}

const JUDGE = 'For each task, mark every key idea present or absent in the learner answer. Present means the answer states the idea '
	+ 'or a clear equivalent; a vaguer or partial version is absent. Return {id, marks: [{keyIdea, present: "yes"|"no", reason}]} '
	+ 'with a one-sentence reason per mark.';

/** Fails unless rows answer every task id once and each row passes `valid`; a broken model run must never read as clean. */
function complete(role, rows, tasks, valid) {
	if (!Array.isArray(rows)) throw new Error(`${role}: no answers`);
	const want = tasks.map((task) => task.id);
	const seen = new Map(rows.map((row) => [row?.id, row]));
	const bad = want.filter((id) => !seen.has(id) || !valid(seen.get(id)));
	if (bad.length || rows.length !== want.length) throw new Error(`${role}: missing, extra or invalid answers: ${bad.slice(0, 5).join(', ') || 'extra rows'}`);
}
const said = (text) => typeof text === 'string' && text.trim().length > 0;

/**
 * Model flags from answered tasks. "asked" must hold two complete blind passes; either pass saying "no" flags the question.
 * solveJudged and accuracy are optional, but when given they must cover every task of their role.
 */
export function modelFlags(answers, pack) {
	const flags = new Map();
	const add = (id, flag) => flags.set(id, [...(flags.get(id) ?? []), flag]);
	if (!Array.isArray(answers.asked)) throw new Error('asked: no answers');
	if (answers.asked.length !== 2) throw new Error('asked: needs two passes');
	answers.asked.forEach((pass, at) => {
		complete(`asked pass ${at + 1}`, pass, pack.asked.tasks, (row) => ['yes', 'no'].includes(row.asked) && said(row.reason));
		for (const row of pass) {
			if (row.asked === 'no') add(row.id.replace(/\/K\d+$/u, ''), { rule: 'key-not-asked', detail: `pass ${at + 1} ${row.id}: ${row.reason}` });
		}
	});
	if (answers.solveJudged) {
		complete('solveJudged', answers.solveJudged, pack.solve.tasks, (row) => Array.isArray(row.marks) && row.marks.length > 0
			&& row.marks.every((mark) => ['yes', 'no'].includes(mark.present) && said(mark.reason)));
		for (const row of answers.solveJudged) {
			const missed = row.marks.filter((mark) => mark.present !== 'yes');
			if (missed.length) add(row.id, { rule: 'lesson-solver-misses', detail: missed.map((mark) => mark.keyIdea).join(' | ') });
		}
	}
	if (answers.accuracy) {
		complete('accuracy', answers.accuracy, pack.accuracy.tasks, (row) => said(row.checked) && Array.isArray(row.faults));
		for (const row of answers.accuracy) for (const fault of row.faults) add(row.id, { rule: `key-${fault.kind}`, detail: fault.detail });
	}
	return flags;
}

/** Catches and false alarms of each rule against a list of question ids a person marked faulty. */
export function score(results, faulty) {
	const truth = new Set(faulty);
	const rules = [...new Set(results.flatMap((row) => row.flags.map((flag) => flag.rule)))].sort();
	const line = (name, hit) => {
		const flagged = results.filter(hit);
		const caught = flagged.filter((row) => truth.has(row.id)).length;
		return { rule: name, flagged: flagged.length, caught, falseAlarms: flagged.length - caught, of: truth.size };
	};
	return [...rules.map((rule) => line(rule, (row) => row.flags.some((flag) => flag.rule === rule))),
		line('any', (row) => row.flags.length > 0)];
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const [file, ...rest] = process.argv.slice(2);
	if (!file) {
		console.error('usage: node scripts/map-quality.mjs <map.json> [--pack out.json] [--answers in.json] [--faulty ids.json] [--out report.json]');
		process.exit(2);
	}
	const option = (name) => { const at = rest.indexOf(name); return at >= 0 ? rest[at + 1] : undefined; };
	const curated = JSON.parse(readFileSync(file, 'utf8'));
	if (option('--pack')) writeFileSync(option('--pack'), `${JSON.stringify(taskPack(curated), null, '\t')}\n`);
	const results = checkMap(curated);
	if (option('--answers')) {
		const extra = modelFlags(JSON.parse(readFileSync(option('--answers'), 'utf8')), taskPack(curated));
		for (const row of results) row.flags.push(...(extra.get(row.id) ?? []));
	}
	if (option('--out')) writeFileSync(option('--out'), `${JSON.stringify(results, null, '\t')}\n`);
	for (const row of results.filter((entry) => entry.flags.length)) {
		console.log(`${row.id}\n${row.flags.map((flag) => `  ${flag.rule}: ${flag.detail}`).join('\n')}`);
	}
	console.log(`${results.filter((row) => row.flags.length).length} of ${results.length} questions flagged`);
	if (option('--faulty')) console.table(score(results, JSON.parse(readFileSync(option('--faulty'), 'utf8'))));
}
