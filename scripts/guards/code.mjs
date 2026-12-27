// Rules about the app's own code: see scripts/check-guards.mjs.
import { dirname, join, normalize } from 'node:path';
import { copy, isTest, server, source, tool, walk, words } from './helpers.mjs';

const code = (file) => /\.(?:[cm]?[jt]sx?|html)$/.test(file);
/** What a file names of other files: imports, `new URL('./a.ts', ...)`, a page's `src="/a.tsx"`, a config's 'src/ui/a.html'. */
const NAMED = /['"`]((?:\.{1,2}\/|@\/|\/|src\/)[^'"`\s]+\.(?:[cm]?[jt]sx?|html)|@\/[\w/-]+)['"`]/g;

export const rules = {
	'fault-on-tutor': {
		on: source,
		find: copy(/\b[Tt]he tutor (?:could(?: not|n[’']t)|can(?:not|[’']t)|did(?: not|n[’']t)|failed|is (?:down|not available|unavailable))\b(?! read)/),
		stops: 'an error blames "the tutor", a name the app does not use for itself: "The tutor could not prepare a question" (#524)',
		fix: 'Name Socratink: "Socratink could not …".',
	},
	// `model-copies-text` stops "begin with "X:"" only where nothing stands between the verb and "with". This one takes any
	// short run of words there, in either order of quote marks, and reports the sentence, not the whole prompt.
	'label-in-reply': {
		on: server,
		find: words(/\b(?:[Bb]egin|[Ss]tart|[Oo]pen|[Pp]refix|[Ee]nd|[Ff]inish)\b[^.\n"“]{0,60}\bwith (?:the (?:word|words|label|line) )?\\?["“][^"”\n$]{1,40}:\\?["”]/g),
		stops: 'the learner reads an internal label, "Socratink-provided:", at the start of a tutor reply',
		fix: 'Let the tutor mark it with a tool (mark_reveal) and let the screen print the label.',
	},
	'odds-as-percent': {
		on: (file) => source(file) || /^src\/.*\.json$/.test(file),
		find: words(/\bodds(?: (?:of|are|is|at))?:? (?:(?:about|around|over|under|near|nearly|only|just) )*\d+(?:\.\d+)?\s?(?:%|percent\b)|\b\d+(?:\.\d+)?% odds\b/gi),
		stops: 'a question tells the learner "odds of 90%": a percentage is a chance, and odds are a ratio (#540)',
		fix: 'Write "a chance of 90%".',
	},
};

export const treeRules = {
	'only-tests-use-it': {
		find: (files, programs) => {
			const uses = new Map();
			const made = [];
			for (const [file, text] of files) if (source(file)) walk(programs(file, text), (node, parents) => {
				if (!/^(?:JSX)?Identifier$/.test(node.type)) return;
				uses.set(node.name, (uses.get(node.name) ?? 0) + 1);
				const holder = parents.at(-1);
				const exported = parents.at(-2)?.type === 'ExportNamedDeclaration' || parents.at(-3)?.type === 'ExportNamedDeclaration';
				if (exported && holder.id === node && /^(?:FunctionDeclaration|ClassDeclaration|VariableDeclarator)$/.test(holder.type)) made.push({ file, what: node.name });
			});
			const tools = [...files].filter(([file]) => tool(file) && !isTest(file)).map(([, text]) => text).join('\n');
			return made.filter(({ what }) => uses.get(what) === 1 && !new RegExp(`\\b${what}\\b`).test(tools));
		},
		stops: 'the retry for a lost reply was merged and tested, and the app never called it',
		fix: 'Call it from the app, or delete it with its test.',
	},
	'file-only-tests-use': {
		find: (files) => {
			const reach = (file, name) => {
				const path = name.startsWith('@/') ? join('src/ui', name.slice(2)) : name.startsWith('/') ? join('src/ui', name)
					: name.startsWith('src/') ? name : normalize(join(dirname(file), name));
				return [path, `${path}.ts`, `${path}.tsx`, join(path, 'index.ts')].find((each) => files.has(each));
			};
			// What runs by itself: the server, the hosted routes, the build and the tools. A test is not a use.
			const queue = [...files.keys()].filter((file) => file === 'src/server.ts' || (code(file) && !file.startsWith('src/') && !isTest(file)));
			const used = new Set(queue);
			while (queue.length) {
				const file = queue.pop();
				for (const [, name] of files.get(file).matchAll(NAMED)) {
					const next = reach(file, name);
					if (next && !used.has(next) && !isTest(next)) { used.add(next); queue.push(next); }
				}
			}
			return [...files.keys()].filter((file) => file.startsWith('src/') && code(file) && !/\.d\.ts$/.test(file) && !isTest(file) && !used.has(file))
				.map((file) => ({ file, what: 'nothing but tests uses it' }));
		},
		stops: 'code nobody asked for sits on main and is read as part of the product: 3 evidence modules only a test imported (94c78ea8)',
		fix: 'Delete it with its tests, or use it.',
	},
};

const U = 'src/ui/a.tsx';
/** [file, the code that broke, its fix]: what scripts/check-guards.test.mjs runs each rule on. */
export const past = {
	'fault-on-tutor': [['src/server/a.ts', "const error = 'The tutor could not prepare a question. Try again.';", "const error = 'Socratink could not prepare a question. Try again.';"]],
	'label-in-reply': [
		['src/learning/a.ts', 'const rule = `begin the turn exactly with "Socratink-provided:" so revealed content stays distinct`;', 'const rule = `call mark_reveal before writing the reveal text`;'],
		['src/learning/a.ts', 'const rule = `begin that feedback with "Socratink-provided:" so the assistance remains distinct`;', 'const rule = `A message starting with "${steeringPrefix}" is the learner\'s pacing control`;'],
		['src/learning/a.ts', 'const rule = `Every response that repairs learner work MUST begin exactly with "Socratink-provided:"`;', 'const rule = `End with a short invitation to try that part once more, not a question.`;'],
	],
	'odds-as-percent': [
		['src/learning/curated-maps/a.json', '{ "prompt": "a model gives the token “time” odds of 90%." }', '{ "prompt": "a model gives the token “time” a chance of 90%." }'],
	],
};
export const pastTrees = {
	'only-tests-use-it': [
		{ 'src/ui/client/a.ts': 'export async function sendChatTurn(conversation, text) {}', [U]: 'const reply = await conversation.read(await conversation.send(text));', 'scripts/a.test.mjs': 'await sendChatTurn(conversation, text);' },
		{ 'src/ui/client/a.ts': 'export async function sendChatTurn(conversation, text) {}', [U]: "import { sendChatTurn } from './client/a.ts'; const reply = await sendChatTurn(conversation, text);" },
	],
	'file-only-tests-use': [
		{ 'src/server.ts': "import './app.ts';", 'src/app.ts': '', 'src/evidence/index.ts': "export * from './record.ts';", 'src/evidence/record.ts': 'export const record = 1;',
			'scripts/evidence-contracts.test.mjs': "import { record } from '../src/evidence/index.ts';" },
		{ 'src/server.ts': "import './app.ts';", 'src/app.ts': "import { record } from './evidence/index.ts';", 'src/evidence/index.ts': "export * from './record.ts';", 'src/evidence/record.ts': 'export const record = 1;',
			'scripts/evidence-contracts.test.mjs': "import { record } from '../src/evidence/index.ts';" },
	],
};
