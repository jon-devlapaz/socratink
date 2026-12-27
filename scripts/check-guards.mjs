// Guards made from Socratink's past bugs: each rule is a kind of mistake that reached learners at least once, and was seen
// to fail on the broken code and pass on the fix (scripts/check-guards.test.mjs holds that code). A rule looks for the
// mistake, not the bug, so new code is covered with no upkeep.
//
// Code that broke a rule before the rule existed is counted in scripts/guards-known.json. A file may not go over its count.
// Lower the counts with `node scripts/check-guards.mjs --tighten`; there is no way to raise them but by hand.
// A line that has to break a rule says why in a `guard-ok: <rule>` comment on it or on the line above.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseSync } from 'vite';

const CODE = /\.[cm]?[jt]sx?$/;
const isTest = (file) => /\.test\.[cm]?[jt]sx?$/.test(file);
const source = (file) => /^(?:src|api)\//.test(file) && CODE.test(file) && !/\.d\.ts$/.test(file) && !isTest(file);
const ui = (file) => file.startsWith('src/ui/') && source(file);
const server = (file) => source(file) && !ui(file);
const tool = (file) => /^(?:scripts|evals|\.claude\/skills\/verify-socratink)\//.test(file) && CODE.test(file);
const styles = (file) => /^src\/ui\/.*\.css$/.test(file);
const page = (file) => /^src\/ui\/.*\.html$/.test(file);
const workflow = (file) => /^\.github\/.*\.ya?ml$/.test(file);

/** Calls `visit(node, parents)` on every syntax node. */
function walk(node, visit, parents = []) {
	if (Array.isArray(node)) { for (const each of node) walk(each, visit, parents); return; }
	if (!node || typeof node !== 'object') return;
	const inner = typeof node.type === 'string' ? [...parents, node] : parents;
	if (inner !== parents) visit(node, parents);
	for (const key in node) if (typeof node[key] === 'object') walk(node[key], visit, inner);
}

const isFunction = (node) => /^(?:ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/.test(node?.type ?? '');
const method = (node) => (node?.type === 'CallExpression' && node.callee.type === 'MemberExpression' ? node.callee.property.name : undefined);

/** A value that says "nothing": undefined, null, false, '', [] or {}. */
function nothing(node) {
	if (!node) return true;
	if (node.type === 'ParenthesizedExpression') return nothing(node.expression);
	if (node.type === 'Identifier') return node.name === 'undefined';
	if (node.type === 'Literal') return !node.regex && !node.value && node.value !== 0;
	return (node.type === 'ArrayExpression' && !node.elements.length) || (node.type === 'ObjectExpression' && !node.properties.length);
}
const returnsNothing = (body) => (body.type === 'BlockStatement'
	? body.body.every((line) => line.type === 'ReturnStatement' && nothing(line.argument)) : nothing(body));

/** The function given to `.catch(f)` or as the second argument of `.then(ok, f)`. */
function rejectionHandler(node) {
	const handler = method(node) === 'catch' || (method(node) === 'then' && node.arguments.length === 2) ? node.arguments.at(-1) : undefined;
	return isFunction(handler) ? handler : undefined;
}
/** Work whose failure is already the answer: a body that is not JSON, a stream or database that is closing anyway. */
const CLOSING = /\.(?:json|cancel|end|close|stop)\(\)$|ROLLBACK|^delay\(/;

/** A rule over the syntax of one file: `test(node, parents, text)` says which nodes break it. */
const nodes = (test) => ({ text, program }) => {
	const found = [];
	walk(program(), (node, parents) => { if (test(node, parents, text)) found.push({ at: node.start, what: text.slice(node.start, node.end) }); });
	return found;
};
const words = (pattern) => ({ text }) => [...text.matchAll(pattern)].map((match) => ({ at: match.index, what: match[0] }));

const blank = (text, pattern) => text.replace(pattern, (part) => part.replace(/[^\n]/g, ' '));
const plainCss = (text) => blank(text, /\/\*[\s\S]*?\*\//g);
/** Innermost CSS rules: { selector, body, at }. */
const cssRules = (text) => [...plainCss(text).matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((match) => ({ selector: match[1].trim(), body: match[2], at: match.index }));
const css = (test) => ({ text }) => cssRules(text).filter(test).map(({ selector, at }) => ({ at, what: selector }));
const declarations = (pattern) => ({ text }) => words(pattern)({ text: plainCss(text) });

/** Words a learner may read: a string, template or JSX text with a space in it. */
const copy = (pattern) => nodes((node, parents) => {
	const value = node.type === 'JSXText' || (node.type === 'Literal' && typeof node.value === 'string') ? node.value
		: node.type === 'TemplateElement' ? node.value.cooked : undefined;
	return Boolean(value) && /[a-z]’?[a-z]* [a-z]/i.test(value) && pattern.test(value) && !/^(?:Import|Export|TSLiteral)/.test(parents.at(-1)?.type);
});

const INPUT = /^(?:button|a|input|textarea|select|summary|Button)$/;
const LAYOUT = String.raw`(?:padding|margin)(?:-[\w-]+)?|(?:max-|min-)?(?:height|width)|top|right|bottom|left|inset(?:-[\w-]+)?|gap|grid-template[\w-]*|all`;

/** `on` picks the files; `find({ file, text, program, files })` lists the breaks; `stops` is what a learner or Jon saw. */
export const rules = {
	// ---- A failure that looks like "nothing there"
	'hidden-failure': {
		on: source,
		find: nodes((node, parents, text) => {
			const handler = rejectionHandler(node);
			if (handler) return returnsNothing(handler.body) && !CLOSING.test(text.slice(node.callee.object.start, node.callee.object.end));
			if (node.type === 'ConditionalExpression') return node.test.type === 'MemberExpression' && node.test.property.name === 'ok' && nothing(node.alternate);
			if (node.type !== 'IfStatement' || node.test.type !== 'UnaryExpression' || node.test.argument.property?.name !== 'ok') return false;
			const name = text.slice(node.test.argument.object.start, node.test.argument.object.end);
			const branch = text.slice(node.consequent.start, node.consequent.end);
			return /^\{?\s*return\b/.test(branch) && !branch.includes(name) && !/\w\(/.test(branch);
		}),
		stops: 'a failed read is taken as "there is nothing": answers lose their grade, Home its cards and a due check its room (#322, #447, #691)',
		fix: 'Return the failure ({ ok: false }) or throw it, and say it where the learner or the log can see it.',
	},
	'lost-reason': {
		on: (file) => server(file) || (tool(file) && !isTest(file)),
		find: nodes((node, parents, text) => {
			if (node.type === 'CatchClause') return !node.param && /console\.error\(/.test(text.slice(node.body.start, node.body.end));
			const handler = rejectionHandler(node);
			return Boolean(handler) && !handler.params.length && /console\.error|log\w*\??\.?\(|error: true/.test(text.slice(handler.body.start, handler.body.end));
		}),
		stops: 'a failure is logged with no cause, so nobody can tell why learners got no grade (#504, #615)',
		fix: 'Take the error (`catch (error)`) and put its reason in the message or the log.',
	},
	'storage-can-throw': {
		on: (file) => ui(file) || page(file),
		find: ({ file, text, program }) => {
			const call = /\b(?:localStorage|sessionStorage)\.(?:get|set|remove)Item\b/g;
			if (page(file)) {
				const tries = [...text.matchAll(/\btry\s*\{/g)].map(({ index }) => [index, closing(text, text.indexOf('{', index))]);
				return words(call)({ text }).filter(({ at }) => !tries.some(([from, to]) => at > from && at < to));
			}
			return nodes((node, parents, code) => node.type === 'CallExpression' && /^(?:window\.)?(?:localStorage|sessionStorage)\.(?:get|set|remove)Item$/.test(code.slice(node.callee.start, node.callee.end))
				&& !parents.some((parent, index) => parent.type === 'TryStatement' && parents[index + 1] === parent.block))({ text, program });
		},
		stops: 'a browser that blocks storage stops the chat from starting, or loses the draft (#183, #233)',
		fix: 'Use src/ui/client/browser-storage.ts, or put the call in a try.',
	},
	'kept-failure': {
		on: (file) => server(file) && file !== 'src/server/setup-once.ts',
		find: nodes((node, parents, text) => node.type === 'AssignmentExpression' && node.operator === '??=' && node.right.type === 'CallExpression'
			&& /\.(?:then|query|connect)\(|\binit\w*\(/.test(text.slice(node.right.start, node.right.end))),
		stops: 'one short database failure is remembered, and chat or sign-in stays broken on that server until it restarts (#78, #80)',
		fix: 'Wrap the setup in setupOnce() (src/server/setup-once.ts).',
	},
	'unowned-connection': {
		on: (file) => source(file) && file !== 'src/server/postgres-pool.ts',
		find: ({ text }) => [...words(/new (?:\w+\.)?Pool\(/g)({ text }),
			...(/\btimeout\s*:|busy_timeout/.test(text) ? [] : words(/new DatabaseSync\(/g)({ text }))],
		stops: 'a dropped idle connection stops the server, or a file another process holds fails as "database is locked" (#91, #537)',
		fix: 'Take Postgres from src/server/postgres-pool.ts. Give SQLite `{ timeout: 5000 }`.',
	},
	'press-with-no-answer': {
		on: ui,
		find: nodes((node, parents, text) => node.type === 'CallExpression' && (node.callee.property ?? node.callee).name === 'addEventListener'
			&& isFunction(node.arguments[1]) && node.arguments[1].async && !/\bcatch\b/.test(text.slice(node.arguments[1].start, node.arguments[1].end))),
		stops: 'saving a key while offline does nothing the learner can see (#70)',
		fix: 'Catch the failure in the listener and show it.',
	},
	'unknown-learner': {
		on: server,
		find: words(/\b(?:userId|ownerId|authDb)\?\s*:|\b(?:userId|ownerId|authDb)\s*:\s*[\w.]+\s*\|\s*undefined/g),
		stops: 'a learner the server cannot name gets the operator\'s key, or is refused their own chats (#14, #34)',
		fix: 'Require it. Refuse the request where the id is read.',
	},
	'left-from-last-turn': {
		on: server,
		find: ({ text }) => words(/^const \w+ = new (?:Map|Set)\b/gm)({ text })
			.filter(({ what }) => !new RegExp(`\\b${what.split(' ')[1]}\\.(?:delete|clear)\\(`).test(text)),
		stops: 'text of a failed reply is read as the next turn\'s (#70)',
		fix: 'Delete the entry when its turn ends, or pass the value along.',
	},
	'stream-left-open': {
		on: source,
		find: ({ text }) => (/finally\s*\{[^}]*(?:releaseLock|cancel)\(/.test(text) ? [] : words(/\.getReader\(\)/g)({ text })),
		stops: 'conversation streams the learner left stay connected (#159)',
		fix: 'Cancel or release the reader in a finally block.',
	},
	// ---- Settings and numbers from outside
	'blank-setting': {
		on: source,
		find: nodes((node, parents, text) => node.type === 'LogicalExpression' && node.operator === '??'
			&& /\benv(?:ironment)?\??\.[A-Z][A-Z\d_]+$/.test(text.slice(node.left.start, node.left.end))),
		stops: 'a setting that is present but blank is used in place of the default, and the tutor has no model (#203)',
		fix: 'Use `||` for a setting, so a blank one falls back.',
	},
	'loose-number': {
		on: server,
		find: words(/\bparse(?:Int|Float)\(/g),
		stops: 'text such as "7 calls" is recorded as the number 7 (#203)',
		fix: 'Match the whole text (/^\\d+$/), then use Number().',
	},
	'private-address': {
		on: source,
		find: words(/https?:\/\/(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|[^/'"`\s]*\.ts\.net)[^'"`\s]*/g),
		stops: 'chat works on one private network and nowhere else',
		fix: 'Read the address from the environment.',
	},
	// ---- What a phone does
	'secure-page-only': {
		on: (file) => ui(file) && file !== 'src/ui/client/random-id.ts',
		find: words(/\bcrypto\.(?:randomUUID|subtle)\b/g),
		stops: 'the app crashes when it is opened from a phone on a local address (#54)',
		fix: 'Use src/ui/client/random-id.ts.',
	},
	'phone-quote': {
		on: (file) => source(file) || (/^evals\//.test(file) && CODE.test(file) && !isTest(file)),
		find: nodes((node) => Boolean(node.regex) && /[a-z]\??'|'\??[a-z]/i.test(node.regex.pattern.replace(/\\/g, '')) && !/[’\u2019]|\\u2019/.test(node.regex.pattern)),
		stops: '"I don’t know" typed on a phone is not read as giving up, so it is graded as an answer (#537, #698)',
		fix: 'Match both marks: [\'’].',
	},
	'hover-only-hint': {
		on: ui,
		find: nodes((node, parents) => node.type === 'JSXAttribute' && node.name.name === 'title' && INPUT.test(parents.at(-1)?.name?.name ?? '')),
		stops: 'a hint that a learner on a phone never sees (#449)',
		fix: 'Show the words, or put them in the accessible name.',
	},
	'shortcut-eats-keys': {
		on: ui,
		find: nodes((node, parents, text) => {
			if (!isFunction(node) || parents.some(isFunction)) return false;
			const body = text.slice(node.start, node.end);
			return /\.key\.to(?:Upper|Lower)Case\(\)|\.key === '[a-zA-Z]'/.test(body) && !/(?:meta|ctrl|alt)Key/.test(body);
		}),
		stops: 'Ctrl+A on a question card picks choice A (#157)',
		fix: 'Leave the key alone when metaKey, ctrlKey or altKey is down.',
	},
	// ---- What counts as the learner's own work
	'help-left-out': {
		on: server,
		find: words(/\breveals:\s*\[\]/g),
		stops: 'an answer given right after the tutor showed it is recorded as the learner\'s own work (#345, #348)',
		fix: 'Pass the help the learner saw (revealsBefore in src/server/skill-map-judge.ts).',
	},
	'open-quote-in-prompt': {
		on: server,
		find: words(/"""\s*\$\{(?!fenced\()[^}]*\}/g),
		stops: 'a learner closes the quote in the grader\'s prompt and writes its instructions (#414)',
		fix: 'Wrap the learner\'s words in fenced().',
	},
	// ---- Words on the screen
	'raw-error-shown': {
		on: ui,
		find: words(/\binstanceof Error \? \w+\.message\b|with status \$\{/g),
		stops: 'the learner reads "Agent submission 13 failed", "Failed to fetch" or a provider\'s text (#17, #176, #516, #524)',
		fix: 'Show words written for the learner. Log the error\'s own.',
	},
	'inside-words': {
		on: source,
		find: copy(/\b(?:[Aa]dmission and|[Ss]ettlement|submission \$?|[Aa]gent submission|model provider|model request|local Socratink model|Modem (?:accepted|declined)|[Ll]og in\b|with no prompt|FreeLLMAPI)/),
		stops: 'the learner reads the app\'s own terms or a vendor\'s name: "Admission and settlement are still unknown", "Modem accepted your feedback" (#176, #229, #516, #572, #575, #606)',
		fix: 'Say what happened and what to do next, in the learner\'s words. The app says "Sign in".',
	},
	'claim-about-learner': {
		on: source,
		find: copy(/\bYou just (?:read|saw|had|wrote)\b|\byou have(?:n[’']t| not) seen\b|\b[Yy]ou have (?:this|mastered)\b|\bYou have $|, without help\b/),
		stops: 'the screen says the learner read, saw or knows something they did not (#404, #561, #679, #682)',
		fix: 'Say what the code knows, or make the sentence depend on the event.',
	},
	'limit-in-words': {
		on: ui,
		find: nodes((node, parents, text) => node.type === 'TemplateLiteral' && node.quasis.some(({ value }) => /[a-z] [a-z]|^ [a-z]/i.test(value.cooked ?? ''))
			&& node.expressions.some((part) => /(?:Limit|Max)$|^MAX_/.test(text.slice(part.start, part.end)))),
		stops: '"You\'ve had 10 turns" to a guest who had a different number (#279)',
		fix: 'Show the count the server sent, or no number.',
	},
	// ---- Order of events
	'late-screen-change': {
		on: ui,
		find: nodes((node, parents, text) => {
			if (node.type !== 'CallExpression' || !/^(?:switchConversation|openConversation|openMap|setLayer|clearPlacementDraft|goHome)$/.test(node.callee.name ?? '')) return false;
			const around = parents.filter(isFunction).at(-1);
			const before = around?.async ? text.slice(around.body.start, node.start) : '';
			const last = before.lastIndexOf('await ');
			return last !== -1 && !/wanted|aborted|latest|stillHere|cancell?ed/.test(before.slice(last));
		}),
		stops: 'a slow room opens after the learner has gone elsewhere, and takes the screen (#641, #642)',
		fix: 'After the await, check that the press is still wanted.',
	},
	'sent-for-learner': {
		on: ui,
		find: nodes((node, parents) => method(node) === 'requestSubmit' && parents.some((parent) => method(parent) === 'then')),
		stops: 'a message the learner never wrote is sent under their name (#403)',
		fix: 'Send only from the learner\'s own press.',
	},
	'typed-or-not': {
		on: ui,
		find: words(/\.isTrusted\b/g),
		stops: 'dictation overwrites the starter the learner just tapped (#267)',
		fix: 'Compare what is in the box with what your code last wrote there.',
	},
	// ---- The model's words
	'model-copies-text': {
		on: server,
		find: copy(/[Ee]nd your reply with exactly|begin (?:it |your reply )?(?:exactly )?with "[^"]+:"/),
		stops: 'the tutor adds a line after the room\'s written question, so the answer is graded on the wrong one (#537)',
		fix: 'Let code show fixed text. The tutor writes only its own words.',
	},
	'model-words-as-id': {
		on: server,
		find: words(/\btarget\s*[!=]==\s*\w+(?:\??\.\w+)*\.target\b/g),
		stops: 'See it shows the same card again because the tutor reworded its target (#336)',
		fix: 'Compare an id, not text a model writes.',
	},
	// ---- Page layout
	'layout-in-motion': {
		on: styles,
		find: declarations(new RegExp(String.raw`transition(?:-property)?\s*:[^;{}]*(?<![\w-])(?:${LAYOUT})(?![\w-])[^;{}]*`, 'g')),
		stops: 'the question slides under the learner\'s thumb as a page loads (#480, #493, #523)',
		fix: 'Move with transform and opacity.',
	},
	'track-too-wide': {
		on: styles,
		find: ({ text }) => declarations(/grid-template(?:-columns)?\s*:[^;{}]*/g)({ text }).filter(({ what }) => /(?<![\w.])1fr/.test(what.replace(/minmax\((?:[^()]|\([^()]*\))*\)/g, ''))),
		stops: 'a long word or button pushes the card wider than a phone (#111, #202)',
		fix: 'Write minmax(0, 1fr).',
	},
	'long-word-runs-out': {
		on: styles,
		find: ({ text }) => [...css(({ body }) => /white-space\s*:\s*pre-wrap/.test(body) && !/overflow-wrap/.test(body))({ text }), ...declarations(/overflow-wrap\s*:\s*break-word/g)({ text })],
		stops: 'a long unbroken word runs out of its card (#566)',
		fix: 'Set overflow-wrap: anywhere.',
	},
	'page-taller-than-phone': {
		on: styles,
		find: declarations(/(?<![\w-])(?:min-)?height\s*:\s*100vh/g),
		stops: 'the whole page scrolls behind the chat on a phone',
		fix: 'Use 100dvh.',
	},
	'comment-in-selector': {
		on: styles,
		find: ({ text }) => [...text.matchAll(/\/\*[\s\S]*?\*\//g)].filter(({ index, 0: comment }) => {
			const before = text.slice(0, index).replace(/\/\*[\s\S]*?\*\//g, '').trimEnd().at(-1);
			const next = text.slice(index + comment.length).replace(/\/\*[\s\S]*?\*\//g, '');
			return before && !/[{};,]/.test(before) && /^\s*[.#:*[\w][^;{}]*\{/.test(next);
		}).map(({ index, 0: what }) => ({ at: index, what })),
		stops: 'the browser drops the rule: the sign-in page did not scroll on a phone held sideways (#661)',
		fix: 'Close the selector list before the comment.',
	},
	'unseen-but-focusable': {
		on: styles,
		find: css(({ selector, body }) => /opacity\s*:\s*0\s*(?:;|$)/.test(body) && /pointer-events\s*:\s*none/.test(body) && !/visibility\s*:\s*hidden/.test(body) && !/::/.test(selector)),
		stops: 'Tab moves into a message box nobody can see (#170)',
		fix: 'Add visibility: hidden.',
	},
	'faint-focus': {
		on: styles,
		find: css(({ selector, body }) => /:focus/.test(selector) && /(?:outline|border|box-shadow)[^;]*color-mix\([^;]*transparent/.test(body)),
		stops: 'a keyboard user cannot see where they are (#116, #661)',
		fix: 'Use the full colour of a token.',
	},
	'key-height-fixed': {
		on: styles,
		find: css(({ selector, body }) => /button|-key\b|choice/.test(selector) && /(?<![\w-])height\s*:\s*[\d.]+(?:px|rem)/.test(body) && !/(?<![\w-])width\s*:/.test(body)),
		stops: 'a label that wraps breaks out of its key (#516)',
		fix: 'Use min-height.',
	},
	'late-page-change': {
		on: styles,
		find: css(({ selector, body }) => /::view-transition/.test(selector) && /animation(?:-delay)?\s*:[^;]*\d(?:ms|s)\b[^;]*\d(?:ms|s)\b/.test(body)),
		stops: 'in Safari the old page fades to bare paper before the new one shows (#516)',
		fix: 'Give a view transition no delay.',
	},
	'live-before-script': {
		on: page,
		find: ({ text }) => words(/<(?:button|textarea|input)\b(?![^>]*\b(?:disabled|hidden|inert)\b)[^>]*>/g)({ text: blank(text, /<template[\s\S]*?<\/template>/g) }),
		stops: 'the learner types and presses Send before anything listens, and the words are lost (#157)',
		fix: 'Render the control disabled; the script turns it on.',
	},
	// ---- Tests that fail for no reason, or pass for none
	'test-reads-source': {
		on: isTest,
		find: words(/readFile(?:Sync)?\([^;\n]*['"`/](?:\.\.\/)*src\/[^;\n]*\.(?:ts|tsx|css)\b/g),
		stops: 'a test that reads the code\'s text passes on broken behaviour',
		fix: 'Run the code. A rule about its text belongs in a check script.',
	},
	'port-race': {
		on: (file) => tool(file) && file !== 'scripts/vite-test-server.mjs',
		find: ({ text }) => (/listenOnFreePort|middlewareMode/.test(text) ? [] : words(/import \{[^}]*\bcreateServer\b[^}]*\} from 'vite'/g)({ text })),
		stops: 'main goes red at random with "Port is already in use" (#294)',
		fix: 'Start it with listenOnFreePort() (scripts/vite-test-server.mjs).',
	},
	'impatient-test': {
		on: tool,
		find: words(/setDefaultTimeout\((?:\d{1,3}|[1-4]_?\d{3})\)/g),
		stops: 'a browser test fails when other tests run beside it (#376)',
		fix: 'Wait at least 5 seconds.',
	},
	'eval-sleeps': {
		on: (file) => /^evals\//.test(file) && CODE.test(file),
		find: words(/await (?:delay|sleep|wait)\(\d[\d_]*\)/g),
		stops: 'an eval sends the next message before the last answer is graded (#517)',
		fix: 'Wait for the event itself.',
	},
	// ---- CI and hosting
	'network-step': {
		on: workflow,
		find: ({ text }) => [...text.matchAll(/^( *)- (?:name|uses|run):[\s\S]*?(?=^\1- |(?![\s\S]))/gm)].filter(([step]) => {
			const live = step.replace(/^\s*#.*$/gm, '');
			return /\bdocker pull\b|\bplaywright install\b|\bapt-get\b/.test(live) && !/timeout-minutes|\btimeout\b|\|\|/.test(live);
		}).map((match) => ({ at: match.index, what: match[0].split('\n')[0] })),
		stops: 'a slow download fails a good PR with no test run (#375, #559, #657, #662)',
		fix: 'Give the step a timeout and one retry, or use an image that has it.',
	},
	'typed-input-as-ref': {
		on: workflow,
		find: words(/\bref:\s*\$\{\{\s*(?:github\.event\.)?inputs\.\w+[^\n]*/g),
		stops: 'the eval stops at checkout when someone gives a short commit id (#367)',
		fix: 'Resolve the input in one step and use its output.',
	},
	'old-run-goes-on': {
		on: (file) => /^\.github\/workflows\//.test(file),
		find: ({ text }) => (/^\s*pull_request:/m.test(text) && !/^concurrency:/m.test(text) ? [{ at: 0, what: 'no concurrency' }] : []),
		stops: 'each push leaves its old run going, and CI minutes run out (#559)',
		fix: 'Add a concurrency group that cancels the run before.',
	},
};

/** Index of the brace that closes the one at `open`. */
function closing(text, open) {
	let depth = 0;
	for (let index = open; index < text.length; index++) {
		if (text[index] === '{') depth++;
		else if (text[index] === '}' && --depth === 0) return index;
	}
	return text.length;
}

/** Rules that need more than one file. `find(files)` gets a Map of path to text and lists { file, what }. */
export const treeRules = {
	'undefined-token': {
		find: (files) => {
			const made = new Set([...files].filter(([file]) => /^src\//.test(file))
				.flatMap(([, text]) => [...text.matchAll(/(--[\w-]+)['"`]?\]?\s*[:,]/g)].map((match) => match[1])));
			return [...files].filter(([file]) => styles(file) || page(file)).flatMap(([file, text]) => [...plainCss(text).matchAll(/var\(\s*(--[\w-]+)/g)]
				.filter((match) => !made.has(match[1]) && !/^--(?:tw|radix)-/.test(match[1])).map((match) => ({ file, what: match[1] })));
		},
		stops: 'the guest sign-in card stays dark on the light page, because its colour is not defined (#80)',
		fix: 'Define the variable, or use one that exists.',
	},
	'sheet-not-loaded': {
		find: (files) => {
			const named = [...files].filter(([file]) => /^src\/|^vite/.test(file)).map(([, text]) => text).join('\n');
			return [...files.keys()].filter((file) => styles(file) && !named.includes(file.split('/').at(-1))).map((file) => ({ file, what: 'no file loads it' }));
		},
		stops: 'the chat card shipped with no styling for eight hours',
		fix: 'Import the stylesheet, or delete it.',
	},
	'class-with-no-style': {
		find: (files) => {
			const styled = [...files].filter(([file]) => /\.css$/.test(file)).map(([, text]) => plainCss(text)).join('\n');
			const read = [...files].filter(([file]) => source(file)).map(([, text]) => text).join('\n');
			return [...files].filter(([file]) => ui(file) || page(file)).flatMap(([file, text]) => [...text.matchAll(/class(?:Name)?\s*=\s*["']([\w -]+)["']/g)]
				// Two words or more: a one-word class, and the utility classes of src/ui/components, come from Tailwind.
				.flatMap((match) => (file.startsWith('src/ui/components/') ? [] : match[1].split(/\s+/)))
				.filter((name) => /^[a-z]+(?:-[a-z]+)+$/.test(name) && !styled.includes(`.${name}`) && !read.includes(`.${name}`) && !/^(?:sr-only|text-|bg-|flex-|items-|justify-|font-|lucide-|rounded-|shadow-)/.test(name))
				.map((what) => ({ file, what })));
		},
		stops: 'the steering bar and the orb\'s picture shipped with no style, and the picture covered the message box (#27)',
		fix: 'Style the class, or drop it.',
	},
	'hidden-shows': {
		find: (files) => {
			const styled = [...files].filter(([file]) => styles(file)).map(([, text]) => plainCss(text)).join('\n');
			return styled && !/\[hidden\][^{]*\{[^}]*display\s*:\s*none\s*!important/.test(styled) ? [{ file: 'src/ui/styles.css', what: 'no rule for [hidden]' }] : [];
		},
		stops: 'the microphone shows in a browser that cannot listen (#157)',
		fix: 'Keep `[hidden] { display: none !important }`.',
	},
	'page-setup': {
		find: (files) => {
			const notched = [...files].some(([file, text]) => styles(file) && /env\(safe-area/.test(text));
			return [...files].filter(([file]) => page(file)).flatMap(([file, text]) => [
				!/THEME_STORAGE_KEY|localStorage\.getItem\([^)]*theme/i.test(text) && 'does not read the learner\'s theme',
				/<html[^>]*\sdata-theme="/.test(text) && 'fixes one theme',
				notched && !/viewport-fit=cover/.test(text) && 'has no viewport-fit=cover, so the notch rules do nothing',
			].filter(Boolean).map((what) => ({ file, what })));
		},
		stops: 'the sign-in and not-found pages ignore the learner\'s theme, and the header sits under the notch (#82, #116, #482)',
		fix: 'Copy the head of src/ui/login.html.',
	},
	'same-words-twice': {
		find: (files, programs) => {
			const seen = new Map();
			for (const [file, text] of files) if (source(file) && !file.startsWith('src/ui/components/')) walk(programs(file, text), (node, parents) => {
				const value = node.type === 'JSXText' || (node.type === 'Literal' && typeof node.value === 'string') ? node.value : node.type === 'TemplateElement' ? node.value.cooked : '';
				const line = (value ?? '').replace(/\s+/g, ' ').trim();
				if (/^(?:Import|Export)/.test(parents.at(-1)?.type) || line.split(' ').length < 5 || !/[a-z] [a-z]/.test(line) || /\b(?:SELECT|INSERT|WHERE|VALUES|CREATE)\b/.test(line)) return;
				seen.set(line, new Set([...(seen.get(line) ?? []), file]));
			});
			return [...seen].filter(([, places]) => places.size > 1).map(([line, places]) => ({ file: [...places].sort()[0], what: `"${line}" is also in ${[...places].sort().slice(1).join(', ')}` }));
		},
		stops: 'one screen is corrected and another still says the old thing: "practice can move your check" stayed after it stopped being true (#366, #589, #679)',
		fix: 'Export the sentence once and use it in both places.',
	},
	'route-not-hosted': {
		find: (files) => (!files.has('vercel.json') ? [] : [...files].filter(([file]) => /^src\/(?:app|app-factory)\.ts$/.test(file))
			.flatMap(([file, text]) => [...text.matchAll(/\.(?:get|post|all)\(\s*'(\/[\w-]+)/g)].filter((match) => match[1] !== '/api' && !files.get('vercel.json').includes(`"${match[1]}`))
				.map((match) => ({ file, what: match[1] })))),
		stops: '/login works on Jon\'s machine and is a 404 on the live site (#64)',
		fix: 'Add the path to vercel.json.',
	},
	'hosting-basics': {
		find: (files) => (!files.has('vercel.json') ? [] : [
			!/immutable/.test(files.get('vercel.json')) && 'does not keep hashed files in the cache',
			![...files.keys()].some((file) => file.endsWith('/404.html')) && 'has no 404 page',
		].filter(Boolean).map((what) => ({ file: 'vercel.json', what }))),
		stops: 'every visit downloads the app again, and a mistyped address has no way back (#64, #505)',
		fix: 'Keep the /assets header and src/ui/404.html.',
	},
	'feature-off-in-ci': {
		find: (files) => (!files.has('.github/workflows/ci.yml') ? [] : [...new Set([...files].filter(([file]) => source(file))
			.flatMap(([, text]) => [...text.matchAll(/import\.meta\.env\.(VITE_\w+)/g)].map((match) => match[1])))]
			.filter((name) => !files.get('.github/workflows/ci.yml').includes(name)).map((what) => ({ file: '.github/workflows/ci.yml', what }))),
		stops: 'CI never opened the feedback form, because the setting that shows it was missing (#203)',
		fix: 'Set the variable to a made-up value in ci.yml.',
	},
};

/** Every break in a tree: { rule, file, line, what }. */
export function findBreaks(files) {
	const parsed = new Map();
	const programs = (file, text) => { if (!parsed.has(file)) parsed.set(file, parseSync(file, text).program); return parsed.get(file); };
	const breaks = [];
	for (const [file, text] of files) {
		const lines = text.split('\n');
		for (const [rule, { on, find }] of Object.entries(rules)) if (on(file)) for (const { at, what } of find({ file, text, files, program: () => programs(file, text) })) {
			const line = text.slice(0, at).split('\n').length;
			if (![lines[line - 1], lines[line - 2]].some((near) => near?.includes(`guard-ok: ${rule}`))) breaks.push({ rule, file, line, what: what.replace(/\s+/g, ' ').slice(0, 120) });
		}
	}
	for (const [rule, { find }] of Object.entries(treeRules)) breaks.push(...find(files, programs).map((each) => ({ rule, ...each })));
	return breaks;
}

/** { rule: { file: count } }, sorted, so the file has one shape. */
export function countBreaks(breaks) {
	const counts = {};
	for (const { rule, file } of [...breaks].sort((a, b) => a.rule.localeCompare(b.rule) || a.file.localeCompare(b.file))) ((counts[rule] ??= {})[file] ??= 0, counts[rule][file]++);
	return counts;
}

/** The breaks in files that hold more of one rule than they are known to. */
export function newBreaks(breaks, known) {
	const counts = countBreaks(breaks);
	return breaks.filter(({ rule, file }) => counts[rule][file] > (known[rule]?.[file] ?? 0));
}

export const guarded = (file) => /^(?:src|api|scripts|evals|\.github|\.claude\/skills\/verify-socratink)\/|^(?:vercel\.json|vite[\w.]*\.ts)$/.test(file)
	&& /\.(?:[cm]?[jt]sx?|css|html|ya?ml|json)$/.test(file) && !/^scripts\/(?:check-guards|guards-known)\b/.test(file);

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const files = new Map(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' })
		.split('\0').filter((file) => guarded(file) && existsSync(file)).map((file) => [file, readFileSync(file, 'utf8')]));
	const store = new URL('./guards-known.json', import.meta.url);
	const known = existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) : {};
	const breaks = findBreaks(files);
	if (process.argv.includes('--tighten')) {
		const counts = countBreaks(breaks);
		for (const rule of Object.keys(counts)) for (const file of Object.keys(counts[rule])) {
			const most = Math.min(counts[rule][file], known[rule]?.[file] ?? 0);
			if (most) counts[rule][file] = most; else delete counts[rule][file];
		}
		writeFileSync(store, `${JSON.stringify(Object.fromEntries(Object.entries(counts).filter(([, places]) => Object.keys(places).length)), null, '\t')}\n`);
	}
	const fresh = newBreaks(breaks, known);
	if (fresh.length) {
		const all = { ...rules, ...treeRules };
		console.error(`Guard check failed. Each of these is a mistake that has reached learners before:\n${[...new Set(fresh.map(({ rule }) => rule))].map((rule) => [
			`\n[${rule}] It stops this: ${all[rule].stops}.`, `  Fix: ${all[rule].fix}`,
			...fresh.filter((each) => each.rule === rule).map(({ file, line, what }) => `  ${file}${line ? `:${line}` : ''}  ${what}`),
			...(known[rule] ? ['  A file listed here may also hold older ones: scripts/guards-known.json says how many it had.'] : []),
		].join('\n')).join('\n')}\n\nIf the code is right, say why in a \`guard-ok: <rule>\` comment on that line.`);
		process.exit(1);
	}
	console.log(`Guard check: ${Object.keys(rules).length + Object.keys(treeRules).length} rules from past bugs hold across ${files.size} files.`);
}
