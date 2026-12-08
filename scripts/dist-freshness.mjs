// The smokes run the built app in dist/ and do not build it. A source edit after the last build made one of them
// test old code and look like a pass or a regression (retro 2026-12-08). They call refuseStaleDist() first.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const inputs = ['src', 'vite.config.ts', 'vite.config.ui.ts', 'package.json'];
const outputs = ['dist/server.mjs', 'dist/client/index.html'];

function newest(path) {
	const stat = statSync(path, { throwIfNoEntry: false });
	if (!stat) return { path, time: 0 };
	if (!stat.isDirectory()) return { path, time: stat.mtimeMs };
	return readdirSync(path).map((name) => newest(join(path, name))).reduce((a, b) => b.time > a.time ? b : a, { path, time: 0 });
}

/** A sentence saying why dist/ under root is older than its sources, or undefined when it is fresh. */
export function staleDist(root = '.') {
	const built = outputs.map((path) => statSync(join(root, path), { throwIfNoEntry: false })?.mtimeMs);
	if (built.includes(undefined)) return `${outputs.join(' or ')} is missing. Run pnpm build first.`;
	const edited = inputs.map((path) => newest(join(root, path))).reduce((a, b) => b.time > a.time ? b : a);
	if (edited.time > Math.min(...built)) return `${edited.path} changed after the last build, so dist/ is stale. Run pnpm build first.`;
}

export function refuseStaleDist(root) {
	const reason = staleDist(root);
	if (!reason) return;
	console.error(reason);
	process.exit(1);
}
