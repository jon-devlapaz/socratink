// Counts the north star from stored skill map checks: of the rooms where a learner got help,
// how many did they later get right with no help. Read-only. Prints counts and a short hash
// per learner, never learner text, ids or room names.
//
//   node scripts/north-star.mjs [--since 2026-12-03] [--later-hours 12]
//
// Reads DATABASE_URL when set, else the local SQLite file.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { resolveDatabaseTarget } from '../src/config/database.ts';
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

/** One row per learner who got help in at least one room, most helped rooms first. */
export function northStar(rows, { since, laterHours = 12 } = {}) {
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
	const learners = new Map();
	for (const map of maps.values()) {
		const count = taughtThenRight(map.checks, laterHours * 60 * 60 * 1000);
		const learner = createHash('sha256').update(map.owner).digest('hex').slice(0, 8);
		const total = learners.get(learner) ?? { learner, maps: 0, helped: 0, rightSameSitting: 0, triedLater: 0, rightLater: 0 };
		total.maps += 1;
		for (const key of ['helped', 'rightSameSitting', 'triedLater', 'rightLater']) total[key] += count[key];
		learners.set(learner, total);
	}
	return [...learners.values()].filter((row) => row.helped > 0).sort((a, b) => b.helped - a.helped);
}

function argument(name) {
	const at = process.argv.indexOf(name);
	return at > 0 ? process.argv[at + 1] : undefined;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const laterHours = Number(argument('--later-hours') ?? 12);
	const rows = northStar(await readRows(resolveDatabaseTarget(process.env)), { since: argument('--since'), laterHours });
	console.table(rows);
	const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
	console.log(`Rooms with help: ${sum('helped')}. Right unhelped in the same sitting: ${sum('rightSameSitting')}.`);
	console.log(`Tried again ${laterHours}+ hours later: ${sum('triedLater')}. Right on that first later try: ${sum('rightLater')}.`);
	console.log('These counts trust the map grader. Its accuracy is not yet measured on the current tutor model.');
}
