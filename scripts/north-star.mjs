// Counts the north star from stored skill map checks: of the rooms where a learner got help,
// how many did they later get right with no help. Read-only. Prints counts and a short hash
// per learner, never learner text, ids or room names.
//
//   node scripts/north-star.mjs [--since 2026-12-03] [--later-hours 12]
//
// Counts twice: once with help as graded (the grader plus the tutor's marks), once with help as code
// saw it (seen-help.ts), and prints how often the two views of help agree. Then counts how far up the
// spaced-check ladder helped rooms got (rungs.ts), under the old rule and the fair rule check-schedule.ts uses since 2026-12-07.
//
// Reads DATABASE_URL when set, else the local SQLite file.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { resolveDatabaseTarget } from '../src/config/database.ts';
import { ladder } from '../src/learning/rungs.ts';
import { atAnswerTime, latestJudgments } from '../src/learning/skill-map.ts';
import { taughtThenRight } from '../src/learning/taught-then-right.ts';

const sql = {
	checks: 'SELECT conversation_id, owner_user_id, check_json FROM socratink_checks ORDER BY seq',
	links: 'SELECT conversation_id, map_conversation_id FROM socratink_map_links',
};

async function readRows(target) {
	if (target.kind === 'postgres') {
		const client = new pg.Client({ connectionString: target.connectionString });
		await client.connect();
		try {
			await client.query('BEGIN READ ONLY');
			return { checks: (await client.query(sql.checks)).rows, links: (await client.query(sql.links)).rows };
		} finally {
			await client.end();
		}
	}
	if (!existsSync(target.filename)) return { checks: [], links: [] };
	const database = new DatabaseSync(target.filename, { readOnly: true });
	try {
		return { checks: database.prepare(sql.checks).all(), links: database.prepare(sql.links).all() };
	} finally {
		database.close();
	}
}

/** Every map's checks, its practice conversations included, keyed by the map's own conversation. */
function mapsOf(rows, since) {
	const home = new Map(rows.links.map((link) => [link.conversation_id, link.map_conversation_id]));
	const maps = new Map();
	for (const row of rows.checks) {
		const check = JSON.parse(row.check_json);
		if (since && check.at < since) continue;
		const mapId = home.get(row.conversation_id) ?? row.conversation_id;
		const map = maps.get(mapId) ?? { owner: row.owner_user_id, checks: [] };
		// A practice conversation numbers its submissions from one again.
		map.checks.push({ ...check, submissionId: `${row.conversation_id}/${check.submissionId}` });
		maps.set(mapId, map);
	}
	return maps;
}

const learnerOf = (owner) => createHash('sha256').update(owner).digest('hex').slice(0, 8);

/** One row per learner who got help in at least one room, most helped rooms first. */
export function northStar(rows, { since, laterHours = 12, view = 'graded' } = {}) {
	const maps = mapsOf(rows, since);
	const learners = new Map();
	for (const map of maps.values()) {
		const count = taughtThenRight(map.checks, laterHours * 60 * 60 * 1000, view);
		const learner = learnerOf(map.owner);
		const total = learners.get(learner) ?? { learner, maps: 0, helped: 0, rightSameSitting: 0, triedLater: 0, rightLater: 0 };
		total.maps += 1;
		for (const key of ['helped', 'rightSameSitting', 'triedLater', 'rightLater']) total[key] += count[key];
		learners.set(learner, total);
	}
	return [...learners.values()].filter((row) => row.helped > 0).sort((a, b) => b.helped - a.helped);
}

const ladderKeys = ['rooms', 'day', 'week', 'month', 'climbs', 'resets', 'resetsAfterClimb'];

/** One row per learner with a helped room: how far up the spaced-check ladder those rooms got (rungs.ts),
 * under the old rule or the fair rule check-schedule.ts uses. */
export function ladderRows(rows, { since, rule = 'now' } = {}) {
	const learners = new Map();
	for (const map of mapsOf(rows, since).values()) {
		const count = ladder(map.checks, rule);
		const learner = learnerOf(map.owner);
		const total = learners.get(learner) ?? Object.fromEntries([['learner', learner], ...ladderKeys.map((key) => [key, 0])]);
		for (const key of ladderKeys) total[key] += count[key];
		learners.set(learner, total);
	}
	return [...learners.values()].filter((row) => row.rooms > 0).sort((a, b) => b.rooms - a.rooms);
}

/** How the two views of help line up on every standing answer that has both. Answers stored before code's view existed are only counted. */
export function helpAgreement(rows, { since } = {}) {
	const tally = { both: 0, gradedOnly: 0, seenOnly: 0, neither: 0, notSeen: 0 };
	// The standing judgment of each answer, as on the map; diagnostics never carry code's view.
	const checks = latestJudgments(rows.checks.map((row) => ({ ...JSON.parse(row.check_json), submissionId: `${row.conversation_id}/${JSON.parse(row.check_json).submissionId}` })));
	for (const check of checks) {
		if (check.kind === 'placement' || (since && check.at < since)) continue;
		if (check.seenHelp === undefined) tally.notSeen += 1;
		else if (check.aided) tally[check.seenHelp ? 'both' : 'gradedOnly'] += 1;
		else tally[check.seenHelp ? 'seenOnly' : 'neither'] += 1;
	}
	return tally;
}

/** Answers to a room's written check on a later day (due-check.ts), kept in two counts that must not be added up.
 * `unseen`: a question the learner had not answered before in that room.
 * `again`: a question the learner has answered before, with feedback: spaced practice. A missed question comes back
 * first (curated-maps.ts laterQuestion), so a room's first later check can be either.
 * An answer that names no question (page rooms, and checks stored before `item`) goes by `later`: 0 is unseen. */
export function laterChecks(rows, { since } = {}) {
	const tally = { unseen: { answered: 0, right: 0 }, again: { answered: 0, right: 0 } };
	for (const { checks } of mapsOf(rows).values()) {
		// Placement asks the room's first question and stores no place.
		const place = (check) => check.item ?? (check.kind === 'placement' ? 0 : undefined);
		const seen = new Set();
		for (const check of latestJudgments(atAnswerTime(checks)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
			const question = `${check.roomId}/${place(check)}`;
			const unseen = place(check) === undefined ? check.later === 0 : !seen.has(question);
			seen.add(question);
			if (check.later === undefined || (since && check.at < since)) continue;
			const count = tally[unseen ? 'unseen' : 'again'];
			count.answered += 1;
			if (check.result === 'correct') count.right += 1;
		}
	}
	return tally;
}

function argument(name) {
	const at = process.argv.indexOf(name);
	return at > 0 ? process.argv[at + 1] : undefined;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const laterHours = Number(argument('--later-hours') ?? 12);
	const since = argument('--since');
	const stored = await readRows(resolveDatabaseTarget(process.env));
	for (const [view, title] of [['graded', 'Help as graded (grader and tutor marks)'], ['seen', 'Help as code saw it (marks or a long explanation; older checks fall back to graded)']]) {
		const rows = northStar(stored, { since, laterHours, view });
		console.log(`\n${title}`);
		console.table(rows);
		const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
		console.log(`Rooms with help: ${sum('helped')}. Right unhelped in the same sitting: ${sum('rightSameSitting')}.`);
		console.log(`Tried again ${laterHours}+ hours later: ${sum('triedLater')}. Right on that first later try: ${sum('rightLater')}.`);
	}
	for (const [rule, title] of [['now', 'Spaced-check ladder, old rule (any later miss or help resets)'], ['fair', 'Spaced-check ladder, fair rule in use (placements and card picks skipped; a rung earned in a sitting stays that sitting)']]) {
		const rows = ladderRows(stored, { since, rule });
		console.log(`\n${title}`);
		console.table(rows);
		const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
		console.log(`Helped rooms: ${sum('rooms')}. Reached a day: ${sum('day')}, a week: ${sum('week')}, a month: ${sum('month')}.`);
		console.log(`Climbs: ${sum('climbs')}. Resets: ${sum('resets')}, of which in the same sitting as the climb: ${sum('resetsAfterClimb')}.`);
	}
	const agree = helpAgreement(stored, { since });
	console.log(`\nThe two views of help: both ${agree.both}, graded only ${agree.gradedOnly}, code only ${agree.seenOnly}, neither ${agree.neither}; ${agree.notSeen} older checks have no code view.`);
	const later = laterChecks(stored, { since });
	console.log(`\nWritten checks on a later day. A question never seen before: ${later.unseen.right} right of ${later.unseen.answered}. A question seen before: ${later.again.right} right of ${later.again.answered}.`);
	console.log('The unseen question is the last of its room and often the hardest, so a miss on it can mean harder, not forgotten.');
	console.log('"Never seen" means never answered, with no feedback seen: Home shows the question before the check opens. This count cannot tell if the learner answered that question in a sitting before 2026-12-16, when sittings still asked it.');
	console.log('Right or wrong still comes from the map grader. Its accuracy is not yet measured on the current tutor model.');
}
