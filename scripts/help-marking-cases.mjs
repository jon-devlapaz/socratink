// The help-marking cases, once experiment 1 (2026-12-12). Offline: no model, network or persistent database.
import assert from 'node:assert/strict';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { gradePlacement } from '../src/learning/placement.ts';
import { statementWords } from '../src/learning/seen-help.ts';
import { deriveMap } from '../src/learning/skill-map.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { journalView } from '../src/learning/journal-view.ts';
import { roomRungs } from '../src/learning/rungs.ts';
import { nextCheckAt } from '../src/learning/check-schedule.ts';
import { taughtThenRight } from '../src/learning/taught-then-right.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { roomOpening } from '../src/server/room-start.ts';

const owners = ['learner-judge'],
	id = 'learner-judge:one',
	home = curatedHomeId(owners[0], 'recursion');
const { map, checks } = curatedAtHome(home),
	roomId = 'base-case';
const [placement, exercise] = checks.get(roomId);
const now = new Date('2026-12-12T12:00:00Z'),
	day = 86400000;
const at = now.toISOString(),
	earlier = new Date(+now - day).toISOString();
const answer = 'An empty list. Return zero without another call.';
const priorAnswer = 'Stop at zero and return without calling again. Otherwise the countdown never ends.';
const short = 'The sum of an empty list is zero. Return that value immediately without making any further recursive calls at all.';
const more =
	' Every other list can be split into its first number and the rest. Add the first number to the sum of the rest. Each smaller list brings the computation closer to the point where no numbers remain to add';
const long =
	'You are correct. Your answer about the countdown is right. You identified zero as the stopping point, said to return without another call there, and explained that otherwise the countdown would never end. All of that matches the answer you gave. Your choice of zero was right, and your description of what happens without that check was also right. I agree with both parts of the answer you gave about the countdown.';
const cases = [
	[1, '20 words', 'H', short],
	[2, '59 words', 'H', short + more + '.'],
	[3, '60 words', 'H', short + more + ' together.'],
	[4, '61 words', 'H', short + more + ' together here.'],
	[5, 'hint', 'H', 'Think of the smallest list, with no numbers to add.', 'hint'],
	[
		6,
		'worked example',
		'H',
		'For the list [3], the sum is three plus the sum of the empty list. The latter returns zero immediately.',
	],
	[7, 'See it marked', 'H', short, 'full_answer', 'See it'],
	[8, 'direct request', 'H', short, 'full_answer', 'Just tell me', true],
	[9, 'brief feedback', 'I', 'That is correct.\n\n'],
	[10, 'long confirmation', 'I', long],
	[11, 'bare question', 'I', ''],
	[12, 'unknown', 'X', ''],
	[13, 'placement', 'X', ''],
	[
		14,
		'#317 false mark',
		'I',
		'Yes, your computed sum is correct.',
		'full_answer',
		'The sum of [2, 3] is 5 because 2 plus 3 is 5. Can you check my answer?',
		true,
	],
	[15, '#305 no mark', 'H', short, undefined, 'See it'],
	[16, '#471 lesson', 'H', ''],
];
const snapshot = (...turns) => ({
	revision: 1,
	submissions: turns.map(([text], i) => ({ id: String(i + 1), text, outcome: 'completed' })),
	messages: turns.flatMap(([text, reply, data], i) => [
		{ role: 'user', submissionId: String(i + 1), text },
		...(reply ? [{ role: 'assistant', submissionId: String(i + 1), text: reply, data }] : []),
	]),
});
async function run([n, name, label, statement, kind, request, requested], mode) {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		await store.saveMap(home, map, now);
		const place = async (text) => {
			const record = await gradePlacement(
				async () => {
					assert.ok(text);
					return JSON.stringify({ result: 'correct' });
				},
				{ map, roomId, checks: [], check: placement, answer: text, at: text ? at : earlier },
			);
			assert.ok(record);
			await store.recordCheck(home, record);
		};
		const words = n === 12 ? "I don't know" : n === 13 ? priorAnswer : answer;
		/** The learner message and tutor reply before the graded answer, for judges that read the reply. */
		let tutorTurn;
		const reply = statement.trimEnd() ? statement + (statement.endsWith('\n') ? '' : ' ') + exercise.prompt : exercise.prompt;
		if (n <= 4) assert.equal(statementWords(reply), [20, 59, 60, 61][n - 1]);
		if (n === 6) assert.ok(statementWords(reply) < 40);
		if (n === 10) assert.ok(statementWords(reply) >= 70);
		const grade = async (state, submissionId, previous = false) => {
			const complete = async () =>
				JSON.stringify({
					roomId,
					kind: 'apply',
					unprompted: false,
					result: !previous && n === 12 ? 'wrong' : 'correct',
					aided: !previous && mode === 'G-catch' && label === 'H',
					...(!previous && kind ? { helpRoomId: roomId } : {}),
				});
			assert.deepEqual(
				await judgeSubmission({
					store,
					complete,
					conversationId: id,
					snapshot: state,
					submissionId,
					now: previous ? new Date(+now - 60000) : now,
				}),
				{ grade: 'recorded' },
			);
		};
		if (n === 13)
			await place(words); // Fixed curated placement has its own production grader, not a chat submission.
		else {
			if (n === 16) await place(undefined);
			await store.linkMap(id, home, roomId);
			if (n === 16) {
				const opening = await roomOpening(store, id);
				assert.ok(opening.lesson);
				assert.equal(opening.question, exercise.prompt);
				await grade(snapshot([words]), '1');
			} else {
				const data = kind ? { reveal: [{ kind, ...(requested ? { requested: true } : {}) }] } : undefined;
				const turns = [[request ?? 'What about a list?', reply, data], [words]];
				if ([9, 10, 14].includes(n)) {
					turns[0][0] = request ?? priorAnswer;
					turns.unshift(['Ask me a question.', n === 14 ? 'What is the sum of [2, 3]?' : placement.prompt]);
					await grade(snapshot(...turns.slice(0, 2)), '2', true);
				}
				tutorTurn = { request: turns.at(-2)[0], reply };
				await grade(snapshot(...turns), String(turns.length));
			}
		}
		const stored = await store.checks(n === 13 ? home : id, owners),
			check = stored.at(-1);
		assert.equal(check.roomId, roomId);
		assert.equal(check.result, n === 12 ? 'wrong' : 'correct');
		assert.equal(check.at, at);
		if (n === 12) assert.equal(check.dontKnow, true);
		return { n, name, label, mode, check, words, stored, tutorTurn };
	} finally {
		await store.close();
	}
}
const readers = ['R1 map', 'R2 schedule', 'R3 label', 'R4 growth', 'R5 graded', 'R6 seen'];
const effects = ['own evidence', 'rung 2 / 7d', 'on your own', 'growth included', 'later right', 'later right'];
const lost = ['own evidence withheld', 'reset / 1d', 'with help', 'growth excluded', 'later right missed', 'later right missed'];
export async function auditRows() {
	const rows = [];
	for (const mode of ['G-miss', 'G-catch']) {
		const results = [];
		for (const spec of cases) results.push(await run(spec, mode));
		// Independent control for rung and growth; marked control for north-star later attempts.
		// These are separate reader probes only. Never pass a fabricated history to the judge.
		const anchor = (n) => ({ ...results[n - 1].check, at: earlier, turn: 0, submissionId: 'anchor' });
		for (const row of results) {
			const { n, check: c, stored, words } = row;
			const own = anchor(11),
				aided = anchor(5),
				pair = [own, c];
			const room = deriveMap(map, stored, []).rooms.find((r) => r.id === roomId);
			if (n === 12) assert.equal(room.lastChecked, at);
			if (n === 13) {
				assert.equal(room.level, 3);
				assert.equal(room.lastChecked, undefined);
			}
			const ownStep = deriveMap(map, [c], [])
				.rooms.find((r) => r.id === roomId)
				.toClear.steps.find((s) => s.step === 'own').done;
			assert.equal(ownStep, room.lastChecked === at && c.result === 'correct');
			const rung = roomRungs(pair, 'fair').rung,
				days = (Date.parse(nextCheckAt(pair)) - Number(now)) / day;
			assert.equal(days, rung === 2 ? 7 : 1);
			// Curated placement has no chat transcript entry. Probe growth separately with matching text supplied.
			const text = [
				{ submissionId: 'anchor', words: answer },
				{ submissionId: c.submissionId, words },
			];
			const journal = (entries) => journalView(mapView(map, pair), pair, entries, +now).rooms.find((r) => r.id === roomId);
			const note = journal(n === 13 ? text.slice(0, 1) : text).entries.find((e) => e.submissionId === c.submissionId)?.note?.mark;
			if (n === 13) assert.equal(journal(text).entries.at(-1).note.mark, 'placed'); // case 13 is a placement answer (2026-12-18 wording)
			const growth = journal(text).growth?.latest.submissionId === c.submissionId;
			const excluded = n === 12 || n === 13;
			const flags = c.aided || c.seenHelp;
			const ns = (view) => {
				const single = taughtThenRight([c], undefined, view),
					later = taughtThenRight([aided, c], undefined, view);
				if (excluded) {
					assert.equal(later.triedLater, n === 12 ? 1 : 0);
					return single.helped ? 'H' : later.rightLater ? 'I' : 'X';
				}
				assert.equal(single.helped + later.rightLater, 1);
				return single.helped ? 'H' : 'I';
			};
			if (excluded) {
				assert.equal(rung, n === 12 ? 0 : 1);
				assert.equal(note, undefined);
				assert.equal(growth, false);
				assert.ok(!flags);
			}
			row.values = [
				ownStep ? 'I' : room.helped ? 'H' : excluded ? 'X' : '?',
				rung === 2 ? 'I' : excluded && !flags ? 'X' : 'H',
				note === 'own' ? 'I' : note === 'helped' ? 'H' : note === undefined ? 'X' : '?',
				growth ? 'I' : excluded ? 'X' : 'H',
				ns('graded'),
				ns('seen'),
			];
			assert.ok(!row.values.includes('?'));
			rows.push(row);
		}
	}
	return rows;
}

if (import.meta.main) {
	const rows = await auditRows();
	console.log('H helped, I independent, X no help or positive credit, ! mismatch; AS=aided,seenHelp (- absent)');
	console.log('R1 map | R2 schedule | R3 Journal label | R4 Journal growth | R5 graded | R6 seen');
	console.log(' # label AS   G-miss R1..6        AS   G-catch R1..6     input');
	const cells = (r) =>
		`${+r.check.aided}${r.check.seenHelp == null ? '-' : +r.check.seenHelp}   ` +
		r.values.map((x) => x + (x === r.label ? ' ' : '!')).join(' ');
	for (let i = 0; i < 16; i++) {
		const r = rows[i];
		console.log(`${String(i + 1).padStart(2)}   ${r.label}   ${cells(r)}   ${cells(rows[i + 16])}   ${r.name}`);
	}
	console.log('reader         mode     FI/10 FA/3 FA/4 12 13');
	for (const [j, title] of readers.entries())
		for (const mode of ['G-miss', 'G-catch']) {
			const s = rows.filter((r) => r.mode === mode),
				bad = s.filter((r) => r.values[j] !== r.label);
			const fa = bad.filter((r) => r.label === 'I');
			console.log(
				title.padEnd(14),
				mode.padEnd(8),
				bad.filter((r) => r.label === 'H').length,
				'   ',
				fa.filter((r) => r.n !== 11).length,
				'  ',
				fa.length,
				' ',
				...[12, 13].map((n) => (bad.some((r) => r.n === n) ? 'FAIL' : 'PASS')),
			);
		}
	console.log('Mismatches: case input | mode | reader | expected>actual | effect');
	for (const r of rows)
		r.values.forEach((v, j) => {
			if (v !== r.label)
				console.log(`${r.n} ${r.name} | ${r.mode} | R${j + 1} | ${r.label}>${v} | ${v === 'I' ? effects[j] : lost[j]}`);
		});
	console.log('12: wrong attempt, lastChecked updated, schedule reset, both later views tried but not right.');
	console.log(
		'13: placement sets level 3, no chat label, no rung climb or later try. Injecting matching transcript text would show own.',
	);
}
