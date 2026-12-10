import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const LIMIT = 1000;
const SOURCE = /\.(ts|tsx|mjs|js|css|html)$/;

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '.', ':(exclude).claude/plugins', ':(exclude).claude/skills/impeccable', ':(exclude).agents/skills/impeccable', ':(exclude)src/ui/components/liquid-glass'], { encoding: 'utf8' })
	.split('\0').filter((file) => SOURCE.test(file) && existsSync(file));
const problems = [];
for (const file of files) {
	const text = readFileSync(file, 'utf8');
	const lines = text.length === 0 ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
	if (lines > LIMIT) {
		problems.push(`${file}: ${lines} lines; limit ${LIMIT}`);
	}
}

if (problems.length) {
	console.error(`File size check failed (split the file or move code to its owner):\n${problems.map((p) => `  ${p}`).join('\n')}`);
	process.exit(1);
}
console.log(`File size check: ${files.length} files within ${LIMIT} lines.`);
