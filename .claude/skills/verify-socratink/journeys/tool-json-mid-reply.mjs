#!/usr/bin/env node
// A mark_reveal input the tutor writes as JSON text after its prose never shows,
// live or after reload, and the prose and question around it still do
// (paired eval run 48467513487). Needs the scripted provider (MIDJSON).
import { connect, send, waitForReply } from '../learner.mjs';

const { learner, evidence, close } = await connect();
let passed = false;
try {
	const tab = await learner.newTab();
	await send(tab, 'Why does ice float? MIDJSON');
	const settled = await waitForReply(tab);
	await tab.screenshot({ path: evidence('tool-json-mid-reply', 'settled.png') });
	await tab.reload();
	const reloaded = await waitForReply(tab);
	await tab.screenshot({ path: evidence('tool-json-mid-reply', 'reloaded.png') });
	const leaked = [settled, reloaded].some((text) => text.includes('{"') || text.includes('"kind"'));
	passed = !leaked && reloaded.includes('Close.') && reloaded.includes('What happens to the spacing');
	console.log(JSON.stringify({ settled, reloaded, leaked }, null, 2));
} finally { await close(); }
console.log(passed ? 'PASS' : 'FAIL', evidence('tool-json-mid-reply', ''));
process.exit(passed ? 0 : 1);
